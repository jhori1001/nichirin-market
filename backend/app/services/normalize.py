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
RARITY_RE = re.compile(r"(?<![0-9A-Z])(UR|SR|R|C)(?![0-9A-Z])")

# 「3枚」「10 枚」
QUANTITY_RE = re.compile(r"([0-9]{1,3})\s*枚")

# パラレル表記。NFKC で ＊ → * に潰れる前提。
#
# ★ ☆ は判定に使わない。実データで「★鬼滅の刃★UR★UR★A01-001★竈門炭治郎★」のように
# 出品者が★を区切り記号として使う例が多数あり、通常版を大量に誤除外したため。
# 公式のパラレル表記は UR＊ なので、レアリティの直後のアスタリスクだけを見る。
PARALLEL_MARKERS = ("パラレル", "PARALLEL")
PARALLEL_STAR_RE = re.compile(r"(?<![0-9A-Z])(UR|SR|R|C)\*")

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


def contains_name(text: str | None, name: str | None) -> bool:
    """カード名が含まれるか。区切り記号のゆれを無視して比較する。"""
    if not name:
        return False
    needle = compact(name)
    if not needle:
        return False
    return needle in compact(text)
