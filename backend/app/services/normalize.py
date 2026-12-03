"""商品タイトル・説明文の正規化とトークン抽出。

商品判定（matching.py）と相場計算の前段で使う純粋関数だけを置く。
DBにもネットワークにも依存しないので、pytest で単体テストできる。
"""

from __future__ import annotations

import re
import unicodedata

# 例: A01-001 / A01001 / A01 001 / ａ０１−００１（NFKC後に半角化される）
CARD_ID_RE = re.compile(r"(?<![0-9A-Z])([A-Z]{1,2}[0-9]{2})[\-\u2010-\u2015\u2212\s_]?([0-9]{3})(?![0-9])")

# レアリティ。前後がラテン文字・数字なら誤検出とみなす（例: "3R" や "CARD" を拾わない）
# MR は 3弾（2026-12-03）で出てきた一番上のレアリティ（A03-009 煉獄杏寿郎）
RARITY_RE = re.compile(r"(?<![0-9A-Z])(MR|UR|SR|R|C)(?![0-9A-Z])")

# 「3枚」「10 枚」
QUANTITY_RE = re.compile(r"([0-9]{1,3})\s*枚")

# パラレル表記。NFKC で ＊ → * に潰れる前提。
#
# ★ ☆ は判定に使わない。実データで「★鬼滅の刃★UR★UR★A01-001★竈門炭治郎★」のように
# 出品者が★を区切り記号として使う例が多数あり、通常版を大量に誤除外したため。
# 公式のパラレル表記は UR＊ なので、レアリティの直後のアスタリスクだけを見る。
PARALLEL_MARKERS = ("パラレル", "PARALLEL")
PARALLEL_STAR_RE = re.compile(r"(?<![0-9A-Z])(MR|UR|SR|R|C)\*")

# 収録弾の表記。「第2弾」「2弾」「二弾」を拾う。
# 「弾」の直前に数があるものだけを見るので、「弾丸」「装弾」には当たらない。
#
# 「段」を「弾」の変換ミスとして一緒に拾う案を試したが、dry-runで無関係な
# カード（A01-003・A02-003など）まで判定が変わった。商品説明文に
# 「○段落目」のような無関係な「n段」が混ざっているとみられ、全カード共通の
# 正規表現を広げるのは危険と判断して見送った（2026-10-01）。
SERIES_RE = re.compile(r"(?:第)?\s*([0-9]{1,2}|[一二三四五六七八九])\s*弾")

# 番号の頭だけを書いた「A02」。カード番号（A02-009）は CARD_ID_RE が拾うので、
# ここは3桁が続かないものだけを見る。
SERIES_PREFIX_RE = re.compile(r"(?<![0-9A-Z])A0([1-9])(?![0-9])")

_KANJI_NUMBERS = {
    "一": 1,
    "二": 2,
    "三": 3,
    "四": 4,
    "五": 5,
    "六": 6,
    "七": 7,
    "八": 8,
    "九": 9,
}

# 全角・半角ゆれを吸収したあとに落とす記号
_SEPARATORS = "・／/｜|,、.。 \t\u3000-_~〜＝=＋+*※◆◇■□●○★☆【】[]（）()「」『』"


def nfkc(text: str | None) -> str:
    """NFKC 正規化。全角英数→半角、半角カナ→全角カナ、＊→* など。"""
    if not text:
        return ""
    return unicodedata.normalize("NFKC", text)


def normalize_for_search(text: str | None) -> str:
    """検索・トークン抽出用。大文字化して空白を1個に潰す（位置関係は保つ）。"""
    normalized = nfkc(text).upper()
    return re.sub(r"[ \t\u3000]+", " ", normalized).strip()


def compact(text: str | None) -> str:
    """比較用。区切り記号と空白をすべて落とした詰め文字列。"""
    normalized = normalize_for_search(text)
    return "".join(ch for ch in normalized if ch not in _SEPARATORS)


_DISPLAY_SUFFIX_RE = re.compile(r"[（(][^）()]*[）)]\s*$")


def strip_display_suffix(name: str | None) -> str:
    """cards.name の末尾に付けた表示用の飾り（「竈門禰豆子（プロモ）」の
    「（プロモ）」）を除く。

    同じ図柄のカードが別に存在するなど、画面での見分けのためだけに付けた
    文字列で、出品者が書くことは無い。出品タイトルとの一致判定（matching.py
    のCardCriteria.name・evaluate_promoのcard_name）にcards.nameをそのまま
    使うと、この飾りのせいで実在する出品まで軒並み不一致になる
    （2026-10-11、竈門禰豆子「（プロモ）」付与後に発覚）。
    """
    return _DISPLAY_SUFFIX_RE.sub("", name or "").strip()


def canonical_card_id(card_id: str | None) -> str | None:
    """A01001 / A01 001 などを A01-001 に揃える。"""
    if not card_id:
        return None
    match = CARD_ID_RE.search(normalize_for_search(card_id))
    if match is None:
        return None
    return f"{match.group(1)}-{match.group(2)}"


def extract_card_ids(text: str | None) -> set[str]:
    """本文中のカードIDをすべて拾い、A01-001 形式に揃えて返す。

    「自カード以外のIDが混ざっているか」を見るのが目的なので、重複は潰す。
    """
    normalized = normalize_for_search(text)
    return {f"{m.group(1)}-{m.group(2)}" for m in CARD_ID_RE.finditer(normalized)}


def extract_explicit_series(text: str | None) -> set[str]:
    """本文中の「n弾」という文字だけを拾う（番号からの割り出しを含まない）。

    カード番号（A01-002 など）の頭からも弾は割り出せるが、それは番号の
    数字そのものが根拠なので、番号の書き間違いを裏付けるのに使えない
    （番号を1弾のものと書き間違えれば、頭も一緒に1弾を指してしまう）。
    番号と独立した裏付けが要る場面では、この「弾」の文字だけを見る。
    """
    normalized = normalize_for_search(text)
    found: set[str] = set()

    for match in SERIES_RE.finditer(normalized):
        raw = match.group(1)
        number = _KANJI_NUMBERS.get(raw) or (int(raw) if raw.isdigit() else 0)
        # 桁数だけで弾を名乗るものは信用しない（「20弾」などは今のところ無い）
        if 1 <= number <= 20:
            found.add(f"{number}弾")

    # 「初版」は1弾のカードにだけ付く言い回し（実データ160件を確認：単体出品で
    # 2弾のカードに付いた例は無く、「1弾 2弾」と両方書いてあるのはどれも
    # 複数弾をまたぐまとめ売り）。「1弾」と書かない出品者でも「初版」は書くため、
    # 1弾パラレル竈門炭治郎（A01-002）で新規の出品がほぼ採用されなくなっていた
    # （2026-09-24、ユーザー報告）。
    if "初版" in normalized:
        found.add("1弾")

    return found


def extract_series(text: str | None) -> set[str]:
    """本文から収録弾の表記を拾い、cards.series と同じ「2弾」の形で返す。

    2弾から、同じ名前・同じレアリティ・同じパラレル区分のカードが
    1弾にも2弾にも存在するようになった（120枚中64枚）。
    カード番号が書かれていない出品でも、弾さえ書いてあれば見分けられる。
    """
    normalized = normalize_for_search(text)
    found = set(extract_explicit_series(text))

    for match in SERIES_PREFIX_RE.finditer(normalized):
        found.add(f"{int(match.group(1))}弾")

    return found


def extract_rarities(text: str | None) -> set[str]:
    """本文中のレアリティ表記を拾う。"""
    return set(RARITY_RE.findall(normalize_for_search(text)))


def extract_max_quantity(text: str | None) -> int | None:
    """「N枚」の最大値。見つからなければ None。"""
    values = [int(v) for v in QUANTITY_RE.findall(normalize_for_search(text))]
    return max(values) if values else None


def looks_parallel(text: str | None) -> bool:
    """パラレル版を指していそうか。"""
    normalized = normalize_for_search(text)
    if any(marker in normalized for marker in PARALLEL_MARKERS):
        return True
    return PARALLEL_STAR_RE.search(normalized) is not None


# 出品タイトルでよく見かける表記ゆれ。左（公式表記）を右のどれで書かれても拾う。
#
# カード番号を書かない出品者が7割いるため、番号に頼れない。
# 名前が唯一の手がかりになる場面が多く、この程度のゆれで取りこぼすと痛い。
# ここに無い字は素直に不一致として扱う（勝手に曖昧一致させると別カードを拾う）。
NAME_VARIANTS: dict[str, tuple[str, ...]] = {
    "冨岡義勇": ("富岡義勇",),
    "竈門炭治郎": ("竃門炭治郎", "かまど炭治郎"),
    "竈門禰豆子": ("竃門禰豆子", "竈門ねずこ", "竈門祢豆子", "竃門祢豆子"),
    "鋼鐵塚蛍": ("鋼鉄塚蛍",),
    "錆兎": ("さびと",),
    "栗花落カナヲ": ("つゆりカナヲ",),
    "嘴平伊之助": ("嘴平猪之助",),
}


def name_candidates(name: str) -> list[str]:
    """公式表記と、その表記ゆれを合わせた候補。"""
    return [name, *NAME_VARIANTS.get(name, ())]


def contains_name(text: str | None, name: str | None) -> bool:
    """カード名が含まれるか。区切り記号のゆれと、よくある誤字を無視して比較する。"""
    if not name:
        return False
    haystack = compact(text)
    if not haystack:
        return False
    for candidate in name_candidates(name):
        needle = compact(candidate)
        if needle and needle in haystack:
            return True
    return False
