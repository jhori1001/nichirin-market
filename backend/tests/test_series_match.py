"""収録弾（1弾/2弾）の見分け。

2弾から、同じ名前・同じレアリティ・同じパラレル区分のカードが
1弾にも2弾にも存在するようになった（竈門炭治郎 UR は A01-001 と A02-001）。
番号も弾も書いていない出品は、どちらのカードか決められない。
"""

from __future__ import annotations

import pytest

from app.services import matching, normalize


class FakeCard:
    def __init__(self, card_id, name, rarity, series, is_parallel=False):
        self.card_id = card_id
        self.name = name
        self.rarity = rarity
        self.series = series
        self.is_parallel = is_parallel
        self.search_keywords = None


TANJIRO_1 = FakeCard("A01-001", "竈門炭治郎", "UR", "1弾")
TANJIRO_2 = FakeCard("A02-001", "竈門炭治郎", "UR", "2弾")
# 2弾にしかいない（1弾に同じ名前・レアリティのカードが無い）
RENGOKU_2 = FakeCard("A02-009", "煉獄杏寿郎", "UR", "2弾", is_parallel=True)


def judge(card, title, *, ambiguous=False):
    return matching.evaluate(
        matching.CardCriteria.from_card(card, ambiguous=ambiguous),
        title=title,
    )


# ---------------------------------------------------------------- 弾の拾い出し


@pytest.mark.parametrize(
    "text, expected",
    [
        ("鬼滅の刃 バトルスラッシュ 2弾 竈門炭治郎 UR", {"2弾"}),
        ("第2弾 竈門炭治郎", {"2弾"}),
        ("第１弾　竈門炭治郎", {"1弾"}),  # 全角も NFKC で半角になる
        ("二弾 竈門炭治郎", {"2弾"}),
        ("A02 竈門炭治郎 UR", {"2弾"}),
        ("A02-001 竈門炭治郎 UR", {"2弾"}),
        ("1弾2弾セット", {"1弾", "2弾"}),
        ("竈門炭治郎 UR", set()),
        # 「弾」がついた別の言葉を弾と読まない
        ("弾丸ライナー 竈門炭治郎", set()),
        # 枚数は弾ではない
        ("竈門炭治郎 2枚", set()),
    ],
)
def test_extract_series(text, expected):
    assert normalize.extract_series(text) == expected


# ---------------------------------------------------------------- 判定


def test_弾が書いてあれば採用される():
    verdict = judge(TANJIRO_2, "鬼滅の刃 日輪バトルスラッシュ 2弾 竈門炭治郎 UR", ambiguous=True)
    assert verdict.is_adopted
    assert verdict.details["series_match"] is True


def test_別の弾だと書いてあれば落ちる():
    verdict = judge(TANJIRO_1, "鬼滅の刃 日輪バトルスラッシュ 2弾 竈門炭治郎 UR", ambiguous=True)
    assert not verdict.is_adopted
    assert verdict.exclusion_reason == "other_series"


def test_弾がどこにも書いていなければ_どちらにも入れない():
    title = "鬼滅の刃 日輪バトルスラッシュ 竈門炭治郎 UR"
    for card in (TANJIRO_1, TANJIRO_2):
        verdict = judge(card, title, ambiguous=True)
        assert not verdict.is_adopted, card.card_id
        assert verdict.exclusion_reason == "ambiguous_series"


def test_番号が書いてあれば弾が無くても採用される():
    verdict = judge(TANJIRO_2, "鬼滅の刃 日輪バトルスラッシュ A02-001 竈門炭治郎 UR", ambiguous=True)
    assert verdict.is_adopted


def test_紛らわしくないカードは今までどおり():
    """他の弾に同じ名前・レアリティが無いカードは、弾が無くても採用する。"""
    verdict = judge(RENGOKU_2, "鬼滅の刃 日輪バトルスラッシュ 煉獄杏寿郎 UR パラレル")
    assert verdict.is_adopted
    assert verdict.details["identified_without_id"] is True


def test_相手の弾が出る前の出品は確定できる扱いになる():
    """ambiguous=False で渡せば、これまでどおり採用される。

    いつ ambiguous を外すかは listing_tracker.is_ambiguous が決める
    （相手の弾がまだ無かった頃の出品なら外す）。
    """
    verdict = judge(TANJIRO_1, "鬼滅の刃 日輪バトルスラッシュ 竈門炭治郎 UR", ambiguous=False)
    assert verdict.is_adopted


def test_弾が書いてあっても_おまけ付きは採用しない():
    """弾の加点だけで採用の線を越えさせない。"""
    verdict = judge(
        TANJIRO_2,
        "鬼滅の刃 日輪バトルスラッシュ 2弾 竈門炭治郎 UR デッキ おまけ",
        ambiguous=True,
    )
    assert not verdict.is_adopted


def test_弾が合っていても_おまけ付きは今までどおり落ちる():
    """弾は点を足さない。足すと、おまけの減点を上回ってしまう。

    本番データで実際に起きた。「【おまけ付】鬼滅の刃 日輪バトルスラッシュ
    1弾 A01-007 UR 冨岡義勇」のような、意図して落としていた出品が5件
    相場に入りかけた（番号60＋名前20＋レアリティ10＋弾20−おまけ30＝80）。
    """
    giyu = FakeCard("A01-007", "冨岡義勇", "UR", "1弾")
    verdict = judge(
        giyu,
        "【おまけ付】鬼滅の刃 日輪バトルスラッシュ 1弾 A01-007 UR 冨岡義勇",
        ambiguous=True,
    )
    assert not verdict.is_adopted
    assert verdict.exclusion_reason == "deck"


def test_弾が複数書いてあるときは落とさない():
    """「1弾2弾セット」はどちらのことか決められないので、弾では落とさない。

    （セットとしての減点は別に効くので、結局は採用されない）
    """
    verdict = judge(TANJIRO_1, "鬼滅の刃 1弾2弾 竈門炭治郎 UR", ambiguous=True)
    assert verdict.exclusion_reason != "other_series"
