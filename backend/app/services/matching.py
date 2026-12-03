"""商品判定アルゴリズム（設計書 10章）。

スコア方式。DBにもネットワークにも依存しないので単体テストできる。

方針:
  - カードIDの完全一致を最重視する（商品タイトルに型番を書く慣習が強いため）
  - 「別カードIDが混ざっている」検出が、キーワード除外より誤判定に強い
  - 「セット」「まとめ」は否定文脈（〜ではありません／〜不可）を除いてから減点する
  - パラレル区分とレアリティの取り違えは減点ではなく即除外にする
  - 2弾からは、名前とレアリティだけでは1枚に決まらない（同じ名前・同じ
    レアリティのカードが1弾にも2弾にもある）。決められない出品は、
    どちらか一方に入れるのではなく、どちらにも入れない
"""

from __future__ import annotations

import datetime as dt

import dataclasses
import re
from collections.abc import Iterable
from typing import Any

from app.services import card_signatures, normalize

DEFAULT_WEIGHTS: dict[str, int] = {
    "card_id": 60,
    # カード番号が無くても、名前とレアリティが一致し、パラレル区分も合っていれば
    # 1弾だけの頃はカードが一意に決まった。2弾からはそうではない
    # （竈門炭治郎 UR が A01-001 と A02-001 の両方にある。120枚中64枚が該当）。
    # 一意に決まらないカードでは、弾が分かるまでこの加点を出さない（ambiguous）。
    # 出品者の7割はカード番号を書かないので、これが無いと大半を取りこぼす。
    "identified_without_id": 40,
    # 別の弾だと書いてある。別カードの番号が書いてあるのと同じ扱いで落とす。
    #
    # 合っている側には点を足さない。足すと、これまで意図して落としていた
    # 「【おまけ付】… 1弾 A01-007 UR 冨岡義勇」のような出品が、
    # おまけの減点(-30)を上回って相場に入ってしまう（実データで5件）。
    # 弾は点ではなく、下の identified_without_id を出してよいかの条件に使う。
    "other_series": -100,
    "name": 20,
    "rarity": 10,
    "image": 20,
    "set": -50,
    "bulk": -50,
    "promo": -100,
    # カードではない商品（フィギュアなど）。混ぜものではなく別物なので、
    # まとめ売りの減点より重く、ロケテ版と同じ扱いで落とす
    "goods": -100,
    # PSA・ARSで鑑定済み（スラブ入り）のカード。生カードとは別物の相場
    # （桁違いに高い）になるため、混ぜられない。goodsと同じ強さで落とす
    "graded": -100,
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
    # そもそもカードではない商品。キャラ名とレアリティらしき文字が並ぶせいで
    # 検索に引っかかり、カードの相場に混ざる。実データで
    # 「国内正規品 パルバース 鬼滅の刃 禰豆子 PalVerse 竈門禰豆子
    #  バトルスラッシュ R」がフィギュアなのに R カードとして
    # 1,199円で採用されていた（他の同カードは 300〜550円）。
    #
    # 判定は大文字に揃えてから当てるので、英字のキーワードは大文字で書く。
    "goods": (
        "フィギュア",
        "PALVERSE",
        "パルバース",
        "ねんどろいど",
        "ぬいぐるみ",
        "マスコット",
        "アクリルスタンド",
        "アクスタ",
        "キーホルダー",
        "缶バッジ",
        "ラバーストラップ",
        "ラバスト",
    ),
    # 第三者鑑定機関（PSA・ARS）でグレーディングされ、スラブケースに
    # 封入された状態のカード。生カードの何倍もの値段になることがあり、
    # 同じカードの相場に混ぜられない（ユーザー指摘、冨岡義勇プロモの
    # 出品に「PSA10」「ARS10」と書かれたものが混ざっていた。2026-10-21）。
    "graded": ("PSA", "ARS"),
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

# UR / SR は誤検出しにくいので、レアリティ不一致の判定にはこの2つだけを使う。
# 3弾の MR（2026-12-03〜）も同じ扱い。「煉獄 MR」の出品が UR の煉獄に入らないように、
# また毎晩の巡回（--high-rarity-only）の対象に入るように
HIGH_CONFIDENCE_RARITIES = frozenset({"MR", "UR", "SR"})

# 除外理由の優先順位（強い順）。複数該当したときにどれを記録するか。
#
# ambiguous_series は「弾さえ分かれば数えられたのに」という状態を表す。
# まとめ売り・セット・ロケテ等はそれ以前に「この出品自体を数えない」で
# 決まる話なので、ambiguous_series より優先する。そうしないと、まとめ売りで
# 弾の手がかりも無い出品が「ambiguous_series」の名目で series_price（弾違いの
# 値段による見直し）の対象になり、27枚セット1,110円のような出品が1枚ぶんの
# 値段として紛れ込む（2026-09-23、番号無し救済を実装した際に発覚）。
REASON_PRIORITY = (
    "other_card",
    "other_series",
    "other_names",
    "parallel_mismatch",
    "rarity_mismatch",
    "goods",
    "graded",
    "promo",
    "complete",
    "set",
    "bulk",
    "deck",
    # 同じ名前・レアリティ・パラレル区分のカードが他の弾にもあり、
    # 出品のどこにも弾の手がかりが無いので、どちらか決められない
    "ambiguous_series",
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
    # 収録弾（"1弾" など）
    series: str | None = None
    # 同じ名前・レアリティ・パラレル区分のカードが、他の弾にもあるか。
    # True のときは、名前とレアリティが揃っただけでは1枚に決められない。
    ambiguous: bool = False
    # このカードに刷られた必殺技の名前と、弾ちがいの同じカードの技名
    # （card_signatures 参照）。タイトルに書いてあれば弾の裏付けになる
    signatures: tuple[str, ...] = ()
    other_signatures: tuple[str, ...] = ()

    @classmethod
    def from_card(
        cls,
        card: Any,
        other_names: Iterable[str] = (),
        ambiguous: bool = False,
    ) -> "CardCriteria":
        match_name = normalize.strip_display_suffix(card.name)
        own = normalize.compact(match_name)
        own_signatures, other_signatures = card_signatures.for_card(
            normalize.canonical_card_id(card.card_id)
        )
        return cls(
            card_id=normalize.canonical_card_id(card.card_id),
            name=match_name,
            rarity=card.rarity,
            is_parallel=bool(card.is_parallel),
            search_keywords=card.search_keywords,
            other_names=tuple(
                n for n in other_names if n and normalize.compact(n) != own
            ),
            series=getattr(card, "series", None),
            ambiguous=ambiguous,
            signatures=own_signatures,
            other_signatures=other_signatures,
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
    raw_card_id_match = bool(criteria.card_id and criteria.card_id in found_ids)

    # --- 減点: 別カードIDの混入（最も誤判定に強いシグナル）--------------
    other_ids = {cid for cid in found_ids if cid != criteria.card_id}
    if other_ids:
        score += weight["other_card_id"]
        reasons.append("other_card")
        details["other_card_ids"] = sorted(other_ids)

    # --- 収録弾 ---------------------------------------------------------
    #
    # 2弾から、同じ名前・同じレアリティ・同じパラレル区分のカードが
    # 1弾にも2弾にも存在するようになった（竈門炭治郎 UR は A01-001 と A02-001）。
    # カード番号が書いていない出品でも、弾さえ書いてあれば見分けられる。
    found_series = normalize.extract_series(haystack)
    details["found_series"] = sorted(found_series)
    series_match = bool(criteria.series and criteria.series in found_series)
    details["series_match"] = series_match

    # 番号の頭からではなく「n弾」と文字で明記されているかだけを見る、
    # 番号と独立した裏付け（下の card_id_match 確定に使う）。
    explicit_series = normalize.extract_explicit_series(haystack)
    details["explicit_series"] = sorted(explicit_series)
    explicit_series_match = bool(criteria.series and criteria.series in explicit_series)

    # 必殺技の名前。弾ごとに別物なので、「n弾」と書いていなくても弾を決められる。
    # 出品者は絵柄を説明するつもりで技名を入れることが多い。
    # このカードの技名だけが書いてあれば「n弾」と書いてあるのと同じに扱い、
    # 弾ちがいの同じカードの技名が書いてあれば、このカードではない。
    own_move = any(p in haystack for p in criteria.signatures)
    other_move = any(p in haystack for p in criteria.other_signatures)
    details["signature"] = "own" if own_move and not other_move else (
        "other" if other_move and not own_move else None
    )
    if own_move and not other_move:
        explicit_series_match = True
    wrong_move = other_move and not own_move

    # 番号も「n弾」の文字も技名も一切無い（完全な無信号）出品の振り分け。
    # 本来は「決められない出品はどちらにも入れない」が原則だが、
    # card_signatures.SILENT_DEFAULT に書かれたカードに限り、無信号を
    # そのカードとみなす（実データで安全性を確認したカードだけ）。
    silent_default = (
        not own_move
        and not other_move
        and not explicit_series
        and not found_ids
        and card_signatures.is_silent_default(criteria.card_id)
    )
    if silent_default:
        explicit_series_match = True
    details["silent_default"] = silent_default

    if wrong_move and not (not series_match and criteria.series and len(found_series) == 1):
        # 別の弾の技名が書いてある（弾の文字では判定できていない場合）
        score += weight["other_series"]
        reasons.append("other_series")

    if not series_match and criteria.series and len(found_series) == 1:
        # 弾が1つだけ書いてあって、それがこのカードの弾ではない。
        # 「1弾2弾セット」のように複数書いてあるときは、どれのことか
        # 決められないので落とさない（セットの減点は別に効く）。
        score += weight["other_series"]
        reasons.append("other_series")

    # ambiguousカード（同名・同レア・同パラレル区分が他の弾にもある64枚）では、
    # 番号の一致だけで弾を確定させない。番号の頭（A01/A02）は番号自体と同じ
    # 数字が根拠なので、番号の書き間違いを見抜けない。実際に、1弾パラレル
    # 竈門炭治郎（A01-002）に、番号だけ誤って書かれた2弾の出品が混入した
    # （2026-09-19）。「n弾」と文字で別に書いてあるときだけ番号を信用する。
    card_id_match = raw_card_id_match and (not criteria.ambiguous or explicit_series_match)
    details["card_id_match"] = card_id_match
    details["card_id_seen"] = raw_card_id_match
    if card_id_match:
        score += weight["card_id"]
    elif raw_card_id_match and criteria.ambiguous and "ambiguous_series" not in reasons:
        reasons.append("ambiguous_series")
        details["ambiguous_series"] = True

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
    #
    # ただし2弾からは「一意に決まる」が成り立たなくなった。同じ名前・
    # 同じレアリティ・同じパラレル区分のカードが1弾にも2弾にもある
    # （120枚中64枚）。そういうカード（ambiguous）では、弾が分かるまで
    # この加点を出さない。出さなければ 名前20＋レアリティ10 の30点止まりで、
    # 採用の線（70）に届かず、どちらの弾にも入らない。
    #
    # 加点を出したままにすると、番号も弾も書いていない出品が、カード番号順に
    # 先へ進む都合で必ず1弾側へ吸い込まれる（＝2弾の取引が1弾の相場に混ざる）。
    #
    # ここでの弾の裏付けも series_match（番号の頭からの割り出しを含む）ではなく
    # explicit_series_match（「n弾」の文字だけ）を見る。番号を書き間違えた出品は
    # 頭の数字も一緒に間違っているので、番号由来の裏付けでは見抜けない。
    could_identify = (
        not details["card_id_match"]
        and not other_ids
        and details["name_match"]
        and rarity_match
    )
    identified = could_identify and (not criteria.ambiguous or explicit_series_match)
    details["identified_without_id"] = identified
    if identified:
        score += weight["identified_without_id"]
    elif could_identify and criteria.ambiguous:
        # 「名前もレアリティも合っているのに、弾が分からないので決められない」
        # を、点が足りなかっただけの出品と区別して記録する
        reasons.append("ambiguous_series")
        details["ambiguous_series"] = True

    # --- 加点: 画像（Phase 7）------------------------------------------
    if image_hamming_distance is not None:
        details["image_distance"] = image_hamming_distance
        if image_hamming_distance <= image_max_distance:
            score += weight["image"]
            details["image_match"] = True

    # --- 減点: セット / まとめ / コンプ / デッキ -------------------------
    for reason, keywords in NEGATIVE_KEYWORDS.items():
        if reason == "promo" and criteria.rarity == "PR":
            # 「プロモ」除外語は、通常カードと同じ番号のまま配られた
            # ロケテスト版・先行配布版を弾くためのもの。このカード自身が
            # プロモ（rarity=PR、例: P01-001）のときは、出品者が「プロモ」
            # 「PR」と書くのは自己申告であり除外理由にならない。これが
            # 無いと、カード番号ありのPRカードの本物の出品が軒並み除外
            # されてしまう（2026-10-21、P01-001を毎晩の巡回に加えた際に
            # 発覚。ユーザー報告「出品されてるのに、データとれてきてない」）。
            continue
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


# ---------------------------------------------------------------- プロモカード（番号なし）
#
# evaluate() は「プロモ」「PROMO」「ロケテ」等を強い除外語として扱う
# （通常カードの番号・レアリティのまま配られるロケテスト版・先行配布版が、
# 本来のカードの相場に紛れ込むのを防ぐため）。カード番号が印字されていない
# プロモカード自体を拾いたいここでは、条件がちょうど逆になる。
# evaluate() の重み・番号判定・弾判定（card_signatures・ambiguous等）は
# カード番号の存在を前提にしており、番号が無いこのカードには使えないので、
# evaluate() には一切手を入れず、完全に別の単純な判定をここに置く
# （2026-10-11、冨岡義勇・竈門禰豆子のプロモ追加）。
#
# 採用条件（すべて満たす）:
#   - 出品タイトルにカード名が含まれる
#   - 出品タイトルに「プロモ」「PROMO」、またはレアリティ"PR"の単独表記がある
#     （出品者自身の申告に限定する。文章だけでは区別が付かない「竈門禰豆子」
#     とだけ書かれた出品の大半は、プロモではなく通常版なので拾わない）
#   - セット・まとめ売り・コンプ・おまけ・フィギュア等の明らかな除外語が無い
#     （evaluate()と同じ除外語を流用。"promo"自体はここでは正の判定材料
#     なので除外語から外す）

_PROMO_EXCLUDE_REASONS = tuple(r for r in NEGATIVE_KEYWORDS if r != "promo")
_PR_TOKEN_RE = re.compile(r"(?<![A-Za-z])PR(?![A-Za-z])")


# 同じ名前のプロモが複数あるとき、出品がどれのものかを文字で見分ける手がかり
# （2026-11-11、冨岡義勇のプロモが2種類あると分かった。ユーザー指摘）。
#
# キーは cards.name（表示用の飾り込み）。手がかりは normalize.compact した
# タイトル（大文字・記号と空白抜き）に対して探すので、ここも同じ形で書く
# （「P02-003」「Ｐ０２－００３」「P02 003」はどれも P02003 になる）。
#
#   キャンペーン版（P02-003）… 成約は約3,600〜4,800円。キャンペーンの景品。
#   配布版（P01-004）       … 約300〜1,300円。おためしメモリーカードと一緒に配られた。
#
# 同じグループの「自分の手がかり」だけがあれば自分、「相手の手がかり」だけが
# あれば相手、どちらも無い・両方ある出品は決められないので、どちらにも入れない
# （相場は件数より正しさを優先する、CLAUDE.md §3）。
# 「非売品」はどちらの出品にも書かれるので手がかりにしない。
PROMO_VARIANT_MARKERS: dict[str, tuple[str, ...]] = {
    "冨岡義勇（プロモ）": (
        "P02003",
        "キャンペーン",
        "NOTFORSALE",
        "プライズ",
        "スペシャルカード",
        "応募",
        "第二弾",
        "2弾",
    ),
    "冨岡義勇（配布プロモ）": (
        "P01004",
        "おためし",
        "お試し",
        "オタメシ",
        "配布",
    ),
}

# 手がかりの無い出品でも、2種類目が出回る前から出ていたものは、1種類目に決めてよい。
# 冨岡義勇の配布版は、おためしメモリーカードの出品が 11/9 に初めて見つかり、
# 11/7 以前に初めて見た手がかり無しの出品はすべて 3,600〜5,000円（キャンペーン版の
# 値段）だった（2026-11-11、inspect で確認）。11/8 は手がかり無しで 1,899円の出品が
# あるため境目に含めない。
# キー: 飾りを除いたカード名 → (この時刻より前に初めて見た出品なら, そのカード)
PROMO_VARIANT_DEFAULT_BEFORE: dict[str, tuple[dt.datetime, str]] = {
    "冨岡義勇": (
        dt.datetime(2026, 11, 8, tzinfo=dt.timezone(dt.timedelta(hours=9))),
        "冨岡義勇（プロモ）",
    ),
}

# 相手のプロモの出品だった（巡回では保存しない・付け直しでは相手へ移す）
OTHER_PROMO_REASON = "other_promo"
# 同じ名前のどのプロモの出品か決められない
AMBIGUOUS_PROMO_REASON = "ambiguous_promo"


def _promo_group(card_label: str) -> list[str]:
    base = normalize.strip_display_suffix(card_label)
    return [
        label
        for label in PROMO_VARIANT_MARKERS
        if normalize.strip_display_suffix(label) == base
    ]


def promo_variant_of(
    title: str | None,
    description: str | None,
    card_label: str,
    first_seen_at: dt.datetime | None = None,
) -> str | None:
    """出品がどのプロモのものか。card_label と同じ名前のグループの中で決める。

    戻り値: 決まったカードの cards.name。決められなければ None。
    グループが無い（同じ名前のプロモが1種類だけの）カードは、card_label をそのまま返す。
    手がかりが1つも無くても、2種類目が出回る前に初めて見た出品は1種類目にする
    （PROMO_VARIANT_DEFAULT_BEFORE）。
    """
    group = _promo_group(card_label)
    if not group:
        return card_label
    text = normalize.compact(f"{title or ''} {description or ''}")
    hits = [
        label
        for label in group
        if any(marker.upper() in text for marker in PROMO_VARIANT_MARKERS[label])
    ]
    if len(hits) == 1:
        return hits[0]
    if not hits and first_seen_at is not None:
        default = PROMO_VARIANT_DEFAULT_BEFORE.get(normalize.strip_display_suffix(card_label))
        if default is not None and first_seen_at < default[0]:
            return default[1]
    return None


def evaluate_promo(
    *,
    title: str | None,
    description: str | None = None,
    card_name: str,
    card_label: str | None = None,
    first_seen_at: dt.datetime | None = None,
) -> MatchResult:
    """card_label（cards.name そのまま）を渡すと、同じ名前のプロモが複数ある
    ときに、どれの出品かも見る（PROMO_VARIANT_MARKERS）。"""
    haystack = normalize.normalize_for_search(f"{title or ''} {description or ''}")
    details: dict[str, Any] = {}

    name_match = normalize.contains_name(haystack, card_name)
    details["name_match"] = name_match

    has_promo_word = _keyword_hit(haystack, "プロモ") or _keyword_hit(haystack.upper(), "PROMO")
    has_pr_token = bool(_PR_TOKEN_RE.search(haystack.upper()))
    details["promo_marker"] = has_promo_word or has_pr_token

    if not name_match or not (has_promo_word or has_pr_token):
        return MatchResult(
            score=0, is_adopted=False, exclusion_reason="no_promo_marker", details=details
        )

    reasons: list[str] = []
    for reason in _PROMO_EXCLUDE_REASONS:
        if any(_keyword_hit(haystack, keyword) for keyword in NEGATIVE_KEYWORDS[reason]):
            reasons.append(reason)

    # evaluate() と同じ「N枚」判定（BULK_QUANTITY_THRESHOLD以上なら複数枚売り）。
    # 「セット」「まとめ」などの語を伴わない「冨岡義勇 プロモ 3枚」のような
    # 出品もここで落とす（2026-10-11、ユーザー指摘「3枚売りとか、まとめ売りは除外して」）。
    quantity = normalize.extract_max_quantity(haystack)
    details["max_quantity"] = quantity
    if quantity is not None and quantity >= BULK_QUANTITY_THRESHOLD and "bulk" not in reasons:
        reasons.append("bulk")

    if reasons:
        return MatchResult(
            score=0, is_adopted=False, exclusion_reason=reasons[0], details=details | {"reasons": reasons}
        )

    if card_label is not None:
        variant = promo_variant_of(title, description, card_label, first_seen_at)
        details["promo_variant"] = variant
        if variant is None:
            return MatchResult(
                score=0, is_adopted=False, exclusion_reason=AMBIGUOUS_PROMO_REASON, details=details
            )
        if variant != card_label:
            return MatchResult(
                score=0, is_adopted=False, exclusion_reason=OTHER_PROMO_REASON, details=details
            )

    return MatchResult(score=100, is_adopted=True, exclusion_reason=None, details=details)
