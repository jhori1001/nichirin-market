"""通常版とパラレルの取り違えを、対になるカードの値段で見直す。

値は本番データの実測にそろえてある。
  1弾 竈門禰豆子 UR      通常(A01-003) 約1,500円 / パラレル(A01-004) 約7,000円
  2弾 竈門禰豆子 UR      通常(A02-003) 約1,100円
"""

from __future__ import annotations

from app.services import matching, sibling_price
from app.services.sibling_price import Reference

# 通常版カードに付く参照（相手＝パラレル）
TO_PARALLEL = Reference(asking=23000, sold=10500, sibling_is_parallel=True)
# パラレルカードに付く参照（相手＝通常版）
TO_NORMAL = Reference(asking=1500, sold=1400, sibling_is_parallel=False)


def adopted(score: int = 70) -> matching.MatchResult:
    return matching.MatchResult(
        score=score, is_adopted=True, exclusion_reason=None, details={}
    )


def judge(price: int, reference: Reference | None, *, sold: bool = False):
    return sibling_price.apply(adopted(), price, reference, sold=sold)


# ------------------------------------------------ 通常版カード側（書き忘れ）


def test_通常版にパラレルの値段が来たら落とす():
    # 冨岡義勇 UR（通常 約2,500円）に並んでいた 9,000円・25,500円
    verdict = judge(9000, TO_PARALLEL)
    assert not verdict.is_adopted
    assert verdict.exclusion_reason == "parallel_suspect"


def test_通常版の普通の値段は残す():
    verdict = judge(2222, TO_PARALLEL)
    assert verdict.is_adopted


def test_通常版側は売れた出品には当てない():
    """売れた価格では通常とパラレルの差が縮み、普通の成約まで落ちたため。"""
    verdict = judge(9000, TO_PARALLEL, sold=True)
    assert verdict.is_adopted


# ------------------------------------------------ パラレルカード側（書きすぎ）


def test_パラレルに通常版の値段が来たら落とす():
    """2弾の通常 UR に「パラレル」と書かれた出品が、1弾のパラレルに入った実例。

    A01-004（相場 約7,000円）に 1,050円・1,100円。同じ日の2弾の通常 UR が
    1,099〜1,200円で、値段も日付も一致していた（2026-09-18〜19）。
    弾も番号も書いていないので、文字では見分けられない。
    """
    verdict = judge(1100, TO_NORMAL)
    assert not verdict.is_adopted
    assert verdict.exclusion_reason == "normal_suspect"
    assert verdict.details["sibling_reference"] == 1500


def test_パラレル側は売れた出品にも当てる():
    """実際に混入したうちの1件は売れた出品だった。"""
    verdict = judge(1100, TO_NORMAL, sold=True)
    assert not verdict.is_adopted
    assert verdict.exclusion_reason == "normal_suspect"


def test_本物のパラレルの値段は残す():
    # 採用中の実データでいちばん安かった 5,000円でも、線（1,500×1.5）の3倍以上
    for price in (5000, 5600, 7000, 12500):
        assert judge(price, TO_NORMAL).is_adopted, price


def test_線のすぐ上は残す():
    # 1,500 × 1.5 = 2,250
    assert judge(2251, TO_NORMAL).is_adopted
    assert not judge(2250, TO_NORMAL).is_adopted


# ------------------------------------------------ 共通


def test_対が無いカードには何もしない():
    assert judge(1100, None).is_adopted


def test_もともと除外されている判定には触らない():
    excluded = matching.MatchResult(
        score=10, is_adopted=False, exclusion_reason="low_score", details={}
    )
    verdict = sibling_price.apply(excluded, 1100, TO_NORMAL, sold=False)
    assert verdict.exclusion_reason == "low_score"


def test_値段が分からない出品には何もしない():
    assert sibling_price.apply(adopted(), None, TO_NORMAL, sold=False).is_adopted


def test_相手側の件数が足りないときは何もしない():
    # _median は件数が足りないと None を返す。その向きの見直しは効かない
    assert judge(1100, Reference(asking=None, sold=None, sibling_is_parallel=False)).is_adopted
