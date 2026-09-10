"""商品判定アルゴリズム（設計書 10章）。

スコア方式。DBにもネットワークにも依存しないので単体テストできる。

方針:
  - カードIDの完全一致を最重視する（商品タイトルに型番を書く慣習が強いため）
  - 「別カードIDが混ざっている」検出が、キーワード除外より誤判定に強い
  - 「セット」「まとめ」は否定文脈（〜ではありません／〜不可）を除いてから減点する
  - パラレル区分とレアリティの取り違えは減点ではなく即除外にする
"""

from __future__ import annotations

import dataclasses
from collections.abc import Iterable
from typing import Any

from app.services import normalize

DEFAULT_WEIGHTS: dict[str, int] = {
    "card_id": 60,
    # カード番号が無くても、名前とレアリティが一致し、パラレル区分も合っていれば
    # このセットではカードが一意に決まる（60枚すべてで重複なしを確認済み）。
    # 出品者の7割はカード番号を書かないので、これが無いと大半を取りこぼす。
    "identified_without_id": 40,
    "name": 20,
    "rarity": 10,
    "image": 20,
    "set": -50,
    "bulk": -50,
    "promo": -100,
    "complete": -50,
    "deck": -30,
    "other_card_id": -100,
    # 他のキャラ名が2つ以上並んでいる出品。実データで
    # 「UR 炭治郎 禰豆子 伊之助 善逸 義勇 しのぶ」のように、
    # セット・まとめ・◯枚 のどれも書かずに複数枚をまとめて売る例があり、
    # そのうちの1枚として採用されて相場を壊していた。
    "other_names": -100,
}

DEFAULT_THRESHOLD = 70

# 減点キーワード。左が exclusion_reason / weights のキー。
NEGATIVE_KEYWORDS: dict[str, tuple[str, ...]] = {
    "set": ("セット", "SET"),
    "bulk": ("まとめ", "まとめ売り", "一括", "大量", "詰め合わせ"),
    "complete": ("コンプ", "コンプリート", "フルコンプ", "全種", "揃い"),
    "deck": ("デッキ", "おまけ", "付属", "特典", "抱き合わせ"),
    # ロケテスト（先行体験会）で配られた別刷り。番号もレアリティも通常版と
    # 同じだが枚数が桁違いに少なく、値段も桁が違う（SR 冨岡義勇で
    # 通常 1,000円前後に対して 49,800円）。同じカードとして混ぜられない。
    "promo": ("ロケテスト", "ロケテ", "プロモ", "PROMO", "先行配布"),
}

# 直後にこれが続く場合は「否定」とみなして減点しない。
# 「傷なし」「折れなし」のようにカード商品で頻出する語は、否定語として扱うと
# 逆にセット品を見逃すため、あえて外している。
NEGATION_SUFFIXES: tuple[str, ...] = (
    "ではありません",
    "ではない",
    "じゃありません",
    "ではございません",
    "ではなく",
    "不可",
)

# 否定判定でキーワードの後ろを何文字見るか
NEGATION_WINDOW = 8

# 「N枚」がこの数以上なら複数枚売りとみなす
BULK_QUANTITY_THRESHOLD = 2

# タイトルにレアリティが何種類並んだら複数枚とみなすか
MULTI_RARITY_THRESHOLD = 3

# UR / SR は誤検出しにくいので、レアリティ不一致の判定にはこの2つだけを使う
HIGH_CONFIDENCE_RARITIES = frozenset({"UR", "SR"})

# 除外理由の優先順位（強い順）。複数該当したときにどれを記録するか。
REASON_PRIORITY = (
    "other_card",
    "other_names",
    "parallel_mismatch",
    "rarity_mismatch",
    "promo",
    "complete",
    "set",
    "bulk",
    "deck",
    "low_score",
)


@dataclasses.dataclass(frozen=True)
class CardCriteria:
    """判定に必要なカード側の情報だけを抜き出したもの。"""

    card_id: str | None
    name: str | None = None
    rarity: str | None = None
    is_parallel: bool = False
    search_keywords: str | None = None
    # このカード以外のキャラ名。複数まとめ売りの検出に使う。
    # 渡さなければ検出しない（従来どおりの判定になる）。
    other_names: tuple[str, ...] = ()

    @classmethod
    def from_card(cls, card: Any, other_names: Iterable[str] = ()) -> "CardCriteria":
        own = normalize.compact(card.name or "")
        return cls(
            card_id=normalize.canonical_card_id(card.card_id),
            name=card.name,
            rarity=card.rarity,
            is_parallel=bool(card.is_parallel),
            search_keywords=card.search_keywords,
            other_names=tuple(
                n for n in other_names if n and normalize.compact(n) != own
            ),
        )


@dataclasses.dataclass
class MatchResult:
    score: int
    is_adopted: bool
    exclusion_reason: str | None
    details: dict[str, Any]


def _keyword_hit(text: str, keyword: str) -> bool:
    """キーワードが否定文脈以外で出現するか。"""
    start = 0
    while True:
        index = text.find(keyword, start)
        if index < 0:
            return False
        tail = text[index + len(keyword) : index + len(keyword) + NEGATION_WINDOW]
        if not any(tail.startswith(suffix) or suffix in tail for suffix in NEGATION_SUFFIXES):
            return True
        start = index + len(keyword)


def evaluate(
    criteria: CardCriteria,
    *,
    title: str | None,
    description: str | None = None,
    weights: dict[str, int] | None = None,
    threshold: int = DEFAULT_THRESHOLD,
    image_hamming_distance: int | None = None,
    image_max_distance: int = 8,
    rarity_mismatch_excludes: bool = True,
) -> MatchResult:
    """1商品を判定する。

    image_hamming_distance を渡すと画像判定（Phase 7）の加点が入る。
    None のときは画像判定なしとして扱う。
    """
    weight = dict(DEFAULT_WEIGHTS)
    if weights:
        weight.update(weights)

    haystack = normalize.normalize_for_search(f"{title or ''} {description or ''}")
    score = 0
    reasons: list[str] = []
    details: dict[str, Any] = {"threshold": threshold}

    # --- 即除外1: パラレル区分の取り違え -------------------------------
    item_parallel = normalize.looks_parallel(haystack)
    details["item_parallel"] = item_parallel
    if item_parallel != criteria.is_parallel:
        return MatchResult(
            score=0,
            is_adopted=False,
            exclusion_reason="parallel_mismatch",
            details=details | {"card_parallel": criteria.is_parallel},
        )

    # --- 即除外2: レアリティの取り違え ---------------------------------
    detected_rarities = normalize.extract_rarities(haystack)
    details["detected_rarities"] = sorted(detected_rarities)
    high_confidence = detected_rarities & HIGH_CONFIDENCE_RARITIES
    if (
        rarity_mismatch_excludes
        and criteria.rarity
        and high_confidence
        and criteria.rarity not in high_confidence
    ):
        return MatchResult(
            score=0,
            is_adopted=False,
            exclusion_reason="rarity_mismatch",
            details=details | {"card_rarity": criteria.rarity},
        )

    # --- 加点: カードID -------------------------------------------------
    found_ids = normalize.extract_card_ids(haystack)
    details["found_card_ids"] = sorted(found_ids)
    if criteria.card_id and criteria.card_id in found_ids:
        score += weight["card_id"]
        details["card_id_match"] = True
    else:
        details["card_id_match"] = False

    # --- 減点: 別カードIDの混入（最も誤判定に強いシグナル）--------------
    other_ids = {cid for cid in found_ids if cid != criteria.card_id}
    if other_ids:
        score += weight["other_card_id"]
        reasons.append("other_card")
        details["other_card_ids"] = sorted(other_ids)

    # --- 減点: 他のカード名が入っている ---------------------------------
    #
    # 「C 矢琶羽 朱紗丸」「UR 竈門炭治郎 嘴平伊之助」のように、セットとも
    # まとめとも枚数とも書かずに複数枚を売る出品が多い。特に R・C・SR で目立つ。
    # 以前は2つ以上並んだときだけ落としていたが、それだと2枚売りが素通りして
    # 1枚ぶんの値段として相場に入っていた（本番データで124件）。1つでも落とす。
    #
    # ただし「累」は「累に刻まれた剣士」の一部でもある。自分の名前の一部に
    # なっている名前は、別のカードを指しているとは限らないので数えない。
    own_name = criteria.name or ""
    others = sorted(
        {
            n
            for n in criteria.other_names
            if n not in own_name and normalize.contains_name(haystack, n)
        }
    )
    details["other_names_found"] = others[:6]
    if others:
        score += weight["other_names"]
        reasons.append("other_names")

    # --- 減点: レアリティが3種類以上書いてある --------------------------
    #
    # 1枚のカードのレアリティは1つしかないので、並んでいれば複数枚を疑える。
    # ただし2種類だと、出品者がタグ代わりに書いただけの単品が巻き込まれた
    # （「鬼滅の刃 SR UR 嘴平伊之助 カード」で1枚など）。
    # 3種類以上並ぶものは実データでは全部まとめ売りだったので、そこで切る。
    if len(detected_rarities) >= MULTI_RARITY_THRESHOLD and "bulk" not in reasons:
        score += weight["bulk"]
        reasons.append("bulk")
        details["multi_rarity"] = sorted(detected_rarities)

    # --- 加点: カード名 -------------------------------------------------
    if normalize.contains_name(haystack, criteria.name):
        score += weight["name"]
        details["name_match"] = True
    else:
        details["name_match"] = False

    # --- 加点: レアリティ -----------------------------------------------
    rarity_match = bool(criteria.rarity and criteria.rarity in detected_rarities)
    if rarity_match:
        score += weight["rarity"]
        details["rarity_match"] = True
    else:
        details["rarity_match"] = False

    # --- 加点: 番号は無いが、名前とレアリティで特定できる -----------------
    #
    # 「A01-008 冨岡義勇 UR パラレル」と書く人は3割ほどで、残りは
    # 「冨岡義勇 UR パラレル」のように番号を書かない。番号だけを頼りにすると
    # 取引の7割が見えなくなる。
    #
    # ここまで来た時点で、パラレル区分とレアリティの取り違えは既に除外済み。
    # 別カードの番号が書かれていれば other_card_id で大きく減点される。
    # そのうえで名前とレアリティが揃っているなら、このセットでは一意に決まる。
    identified = (
        not details["card_id_match"]
        and not other_ids
        and details["name_match"]
        and rarity_match
    )
    details["identified_without_id"] = identified
    if identified:
        score += weight["identified_without_id"]

    # --- 加点: 画像（Phase 7）------------------------------------------
    if image_hamming_distance is not None:
        details["image_distance"] = image_hamming_distance
        if image_hamming_distance <= image_max_distance:
            score += weight["image"]
            details["image_match"] = True

    # --- 減点: セット / まとめ / コンプ / デッキ -------------------------
    for reason, keywords in NEGATIVE_KEYWORDS.items():
        if any(_keyword_hit(haystack, keyword) for keyword in keywords):
            score += weight[reason]
            reasons.append(reason)

    # --- 減点: 「N枚」が2以上 -------------------------------------------
    quantity = normalize.extract_max_quantity(haystack)
    details["max_quantity"] = quantity
    if quantity is not None and quantity >= BULK_QUANTITY_THRESHOLD and "bulk" not in reasons:
        score += weight["bulk"]
        reasons.append("bulk")

    details["score"] = score
    is_adopted = score >= threshold
    exclusion_reason: str | None = None
    if not is_adopted:
        exclusion_reason = next((r for r in REASON_PRIORITY if r in reasons), "low_score")

    return MatchResult(
        score=score,
        is_adopted=is_adopted,
        exclusion_reason=exclusion_reason,
        details=details,
    )
