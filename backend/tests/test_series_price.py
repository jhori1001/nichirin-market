"""番号は合っているのに弾の文字が無い出品を、対になる弾の値段で見直す。

1弾パラレル竈門炭治郎（A01-002、相場 約6,000円）で、9/17の2弾解禁後に
「番号は書いてあるが『1弾』も技名も書いていない」出品が ambiguous_series に
落ち、新規の採用がほぼ止まった実例（2026-09-22）。
"""

from __future__ import annotations

from app.services import matching, series_price
from app.services.series_price import Reference

REF = Reference(own_asking=6000, own_sold=5500, other_asking=13000, other_sold=12000)


def ambiguous_with_number(score: int = 40) -> matching.MatchResult:
    """番号は一致しているが、弾の文字が無くて保留になった判定。"""
    return matching.MatchResult(
        score=score,
        is_adopted=False,
        exclusion_reason="ambiguous_series",
        details={"card_id_seen": True},
    )


def ambiguous_without_number(score: int = 30) -> matching.MatchResult:
    """番号すら書いていない出品。"""
    return matching.MatchResult(
        score=score,
        is_adopted=False,
        exclusion_reason="ambiguous_series",
        details={"card_id_seen": False},
    )


def judge(verdict, price, reference=REF, *, sold=False):
    return series_price.apply(verdict, price, reference, sold=sold)


def test_自分の弾の値段なら確定させる():
    verdict = judge(ambiguous_with_number(), 6200)
    assert verdict.is_adopted
    assert verdict.exclusion_reason is None


def test_相手の弾の値段に近ければ保留のまま():
    # 6,000円(自分)より13,000円(相手)に近い→番号の書き間違いを疑う
    verdict = judge(ambiguous_with_number(), 11000)
    assert not verdict.is_adopted
    assert verdict.exclusion_reason == "ambiguous_series"


def test_ちょうど中間は保留のまま():
    # 中間(9500)は「同じか相手の方が近い」扱いで、確定させない側に倒す
    verdict = judge(ambiguous_with_number(), 9500)
    assert not verdict.is_adopted


def test_番号が無い出品には何もしない():
    # 番号すら書いていない出品は、値段だけでは弾を決められない
    verdict = judge(ambiguous_without_number(), 6200)
    assert not verdict.is_adopted
    assert verdict.exclusion_reason == "ambiguous_series"


def test_ambiguous_series以外の除外には触らない():
    verdict = matching.MatchResult(
        score=10, is_adopted=False, exclusion_reason="low_score", details={"card_id_seen": True}
    )
    result = judge(verdict, 6200)
    assert result.exclusion_reason == "low_score"


def test_採用済みの判定には触らない():
    verdict = matching.MatchResult(
        score=90, is_adopted=True, exclusion_reason=None, details={"card_id_seen": True}
    )
    result = judge(verdict, 6200)
    assert result.is_adopted
    assert result is verdict or result.exclusion_reason is None


def test_参照が無ければ何もしない():
    verdict = judge(ambiguous_with_number(), 6200, reference=None)
    assert not verdict.is_adopted


def test_値段が分からなければ何もしない():
    verdict = series_price.apply(ambiguous_with_number(), None, REF, sold=False)
    assert not verdict.is_adopted


def test_自分の相場がまだ無ければ何もしない():
    ref = Reference(own_asking=None, own_sold=None, other_asking=13000, other_sold=12000)
    verdict = judge(ambiguous_with_number(), 6200, reference=ref)
    assert not verdict.is_adopted


def test_相手の相場が無ければ自分の相場だけで確定させる():
    ref = Reference(own_asking=6000, own_sold=5500, other_asking=None, other_sold=None)
    verdict = judge(ambiguous_with_number(), 20000, reference=ref)
    assert verdict.is_adopted


def test_売れた値段は売れた相場と比べる():
    verdict = judge(ambiguous_with_number(), 5600, sold=True)
    assert verdict.is_adopted
    verdict = judge(ambiguous_with_number(), 11500, sold=True)
    assert not verdict.is_adopted
