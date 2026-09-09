"""カードの状態（コンディション）の分類。

Yahoo!フリマの状態コードを「完美品」「美品」「傷あり」に振り分ける。
同じカードでも状態で価格が変わるため、相場を混ぜないようにするのが目的。

実データで確認できたコード（2026-08-23 時点の件数）:
    new     新品、未使用          59件
    used10  未使用に近い          36件
    used20  目立った傷や汚れなし  35件
    used40  やや傷や汚れあり      10件
    used60  傷や汚れあり           2件
    （used80 全体的に状態が悪い は未出現だが定義に含めておく）

線引きの根拠（2026-09-09 の成約価格・UR パラレル）:
    new 8,250 / used10 8,500 / used20 8,000 / used40 7,094

上3つはほぼ同じ値段で、状態そのものは値段をあまり動かしていない。
「未使用に近い」は新品より高いくらいで、カードでは
「パックから出してすぐスリーブに入れた」に使われる表現なので完美品側に入れる。

この線引きは app_settings の condition.mint_grades / condition.good_grades で
変更できる。変えた翌日の走査で全出品の分類が付け直される。
"""

from __future__ import annotations

from typing import Iterable

# 相場を出す単位
GRADE_ALL = "all"
GRADE_MINT = "mint"
GRADE_GOOD = "good"
GRADE_DAMAGED = "damaged"
GRADE_UNKNOWN = "unknown"

GRADE_LABEL = {
    GRADE_ALL: "すべて",
    GRADE_MINT: "完美品",
    GRADE_GOOD: "美品",
    GRADE_DAMAGED: "傷あり",
    GRADE_UNKNOWN: "状態不明",
}

# 相場として保存する単位（unknown は all にだけ含める）
PRICED_GRADES = (GRADE_ALL, GRADE_MINT, GRADE_GOOD, GRADE_DAMAGED)

# 既定の線引き
DEFAULT_MINT_GRADES = ("new", "used10")
DEFAULT_GOOD_GRADES = ("used20",)

# 出品ページでの表示名（画面に出すため）
CONDITION_LABEL = {
    "new": "新品、未使用",
    "used10": "未使用に近い",
    "used20": "目立った傷や汚れなし",
    "used40": "やや傷や汚れあり",
    "used60": "傷や汚れあり",
    "used80": "全体的に状態が悪い",
}

KNOWN_CONDITIONS = tuple(CONDITION_LABEL)


def classify(
    item_condition: str | None,
    mint_grades: Iterable[str] | None = None,
    good_grades: Iterable[str] | None = None,
) -> str:
    """状態コードを mint / good / damaged / unknown に振り分ける。"""
    if not item_condition:
        return GRADE_UNKNOWN
    code = item_condition.strip().lower()
    mint = tuple(mint_grades) if mint_grades is not None else DEFAULT_MINT_GRADES
    good = tuple(good_grades) if good_grades is not None else DEFAULT_GOOD_GRADES
    if code in mint:
        return GRADE_MINT
    if code in good:
        return GRADE_GOOD
    if code in KNOWN_CONDITIONS:
        return GRADE_DAMAGED
    # 未知のコードは勝手に「傷あり」にせず、不明として相場から外す
    return GRADE_UNKNOWN


def condition_label(item_condition: str | None) -> str:
    if not item_condition:
        return "不明"
    return CONDITION_LABEL.get(item_condition.strip().lower(), item_condition)


def grade_label(grade: str) -> str:
    return GRADE_LABEL.get(grade, grade)
