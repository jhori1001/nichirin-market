"""収録弾（1弾/2弾）の見分け。

2弾から、同じ名前・同じレアリティ・同じパラレル区分のカードが
1弾にも2弾にも存在するようになった（竈門炭治郎 UR は A01-001 と A02-001）。
番号も弾も書いていない出品は、どちらのカードか決められない。
"""

from __future__ import annotations

import datetime as dt

import pytest

from app.services import listing_tracker, matching, normalize


class FakeCard:
    _next_id = 1

    def __init__(self, card_id, name, rarity, series, is_parallel=False, first_seen_at=None):
        self.id = FakeCard._next_id
        FakeCard._next_id += 1
        self.card_id = card_id
        self.name = name
        self.rarity = rarity
        self.series = series
        self.is_parallel = is_parallel
        self.search_keywords = None
        self.first_seen_at = first_seen_at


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
        # 「初版」は1弾のカードにだけ付く言い回し（実データで確認、2026-09-24）
        ("鬼滅の刃 日輪バトルスラッシュ 竈門炭治郎 UR パラレル 初版", {"1弾"}),
        ("【初版】竈門炭治郎 UR", {"1弾"}),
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


def test_番号だけでは弾が無ければ確定しない():
    """ambiguousカードでは、番号の一致だけでは弾を確定させない。

    番号の書き間違いを見抜けないため（下の実例テスト参照）。番号の頭
    （A02など）から弾を割り出すのも、番号自体と同じ数字が根拠なので同様。
    「n弾」の文字が別に書いてあるときだけ確定する。
    """
    verdict = judge(TANJIRO_2, "鬼滅の刃 日輪バトルスラッシュ A02-001 竈門炭治郎 UR", ambiguous=True)
    assert not verdict.is_adopted
    assert verdict.exclusion_reason == "ambiguous_series"


def test_番号と弾の両方が書いてあれば確定する():
    verdict = judge(
        TANJIRO_2, "鬼滅の刃 日輪バトルスラッシュ 2弾 A02-001 竈門炭治郎 UR", ambiguous=True
    )
    assert verdict.is_adopted
    assert verdict.details["card_id_match"] is True


def test_初版と書いてあれば1弾として確定する():
    """1弾パラレル竈門炭治郎（A01-002）の実物出品の多くは「1弾」ではなく
    「初版」と書かれている。番号も「1弾」の文字も無くても、「初版」だけで
    確定できないと新規の採用がほぼ止まる（2026-09-24、ユーザー報告）。
    """
    tanjiro_parallel_1 = FakeCard("A01-002", "竈門炭治郎", "UR", "1弾", is_parallel=True)
    verdict = judge(
        tanjiro_parallel_1,
        "鬼滅の刃 日輪バトルスラッシュ 竈門炭治郎 UR パラレル 初版",
        ambiguous=True,
    )
    assert verdict.is_adopted
    assert verdict.details["series_match"] is True


def test_番号を弾違いで書き間違えた出品は確定しない():
    """1弾パラレル竈門炭治郎（A01-002）に、番号を書き間違えた2弾の出品が
    混入した実例（2026-09-19）。出品者の書いた番号自体が信用できないため、
    番号だけが一致していても、その弾だと確定してはいけない。
    """
    tanjiro_parallel_1 = FakeCard("A01-002", "竈門炭治郎", "UR", "1弾", is_parallel=True)
    verdict = judge(
        tanjiro_parallel_1,
        "鬼滅の刃 日輪バトルスラッシュ A01-002 竈門炭治郎 UR パラレル",
        ambiguous=True,
    )
    assert not verdict.is_adopted
    assert verdict.exclusion_reason == "ambiguous_series"


def test_紛らわしくないカードは今までどおり():
    """他の弾に同じ名前・レアリティが無いカードは、弾が無くても採用する。"""
    verdict = judge(RENGOKU_2, "鬼滅の刃 日輪バトルスラッシュ 煉獄杏寿郎 UR パラレル")
    assert verdict.is_adopted


def test_弾の手がかりが無いまとめ売りは_ambiguous_seriesではなくbulkになる():
    """series_price（弾違いの値段で見直す仕組み）は exclusion_reason が
    ambiguous_series の出品だけを対象にする。弾の手がかりが無い出品が
    同時にまとめ売りでもある場合、ambiguous_series ではなく bulk が
    記録されないと、27枚セット1,110円のような出品が series_price に
    拾われて1枚ぶんの値段として紛れ込む（2026-09-23に発覚）。
    """
    verdict = judge(
        TANJIRO_1,
        "鬼滅の刃 日輪バトルスラッシュ 竈門炭治郎 UR まとめ売り 27枚",
        ambiguous=True,
    )
    assert not verdict.is_adopted
    assert verdict.exclusion_reason == "bulk"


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


# ---------------------------------------------------------------- 発売日の線引き


class _FakeResult:
    def __init__(self, rows):
        self._rows = rows

    def scalars(self):
        return self._rows


class FakeSession:
    """ambiguity_cutoffs はカードを一覧で読むだけなので、それだけ返す。"""

    def __init__(self, cards):
        self._cards = cards

    def execute(self, _stmt):
        return _FakeResult(self._cards)


JST = listing_tracker.JST
BEFORE_RELEASE = dt.datetime(2026, 9, 16, 23, 0, tzinfo=JST)
AFTER_RELEASE = dt.datetime(2026, 9, 17, 0, 30, tzinfo=JST)


def _cutoffs():
    cards = [
        # 1弾と2弾に同じ「竈門炭治郎 UR」がいる
        FakeCard("A01-001", "竈門炭治郎", "UR", "1弾", first_seen_at=dt.datetime(2026, 8, 28, tzinfo=JST)),
        FakeCard("A02-001", "竈門炭治郎", "UR", "2弾", first_seen_at=dt.datetime(2026, 9, 16, tzinfo=JST)),
        # 2弾にしかいない
        FakeCard("A02-009", "煉獄杏寿郎", "UR", "2弾", is_parallel=True,
                 first_seen_at=dt.datetime(2026, 9, 16, tzinfo=JST)),
    ]
    return cards, listing_tracker.ambiguity_cutoffs(FakeSession(cards))


def test_紛らわしいカードだけが境目を持つ():
    cards, cutoffs = _cutoffs()
    tanjiro_1, tanjiro_2, rengoku = cards
    assert tanjiro_1.id in cutoffs
    assert tanjiro_2.id in cutoffs
    # 他の弾に同じ名前・レアリティがいないカードは対象外
    assert rengoku.id not in cutoffs


def test_境目は発売日の0時になる():
    """公式一覧で初めて見た日（9/16）ではなく、発売日（9/17）の0時。

    クローラーが気づくのは発売の前日のこともあるので、そのままだと
    発売前日の1弾の出品まで「決められない」に倒れてしまう。
    """
    cards, cutoffs = _cutoffs()
    tanjiro_1 = cards[0]
    assert cutoffs[tanjiro_1.id] == dt.datetime(2026, 9, 17, 0, 0, tzinfo=JST)


def test_発売前の出品は1弾で確定できる():
    cards, cutoffs = _cutoffs()
    tanjiro_1 = cards[0]
    assert not listing_tracker.is_ambiguous(cutoffs, tanjiro_1.id, BEFORE_RELEASE)
    assert listing_tracker.is_ambiguous(cutoffs, tanjiro_1.id, AFTER_RELEASE)


def test_2弾側は発売日より前の出品が無いので常に紛らわしい():
    cards, cutoffs = _cutoffs()
    tanjiro_2 = cards[1]
    # 相手（1弾）はずっと前からあるので、いつの出品でも決められない
    assert listing_tracker.is_ambiguous(cutoffs, tanjiro_2.id, BEFORE_RELEASE)
    assert listing_tracker.is_ambiguous(cutoffs, tanjiro_2.id, AFTER_RELEASE)


def test_対象外のカードは紛らわしくない():
    cards, cutoffs = _cutoffs()
    rengoku = cards[2]
    assert not listing_tracker.is_ambiguous(cutoffs, rengoku.id, AFTER_RELEASE)


# ---------------------------------------------------------------- カード以外の商品


def test_フィギュアはカードの相場に入れない():
    """実データで、フィギュアが R カードとして 1,199円 で採用されていた。

    「国内正規品 パルバース 鬼滅の刃 禰豆子 PalVerse 竈門禰豆子
     バトルスラッシュ R」。同じカードの他の出品は 300〜550円。
    """
    nezuko = FakeCard("A01-021", "竈門禰豆子", "R", "1弾")
    verdict = judge(
        nezuko,
        "国内正規品 パルバース 鬼滅の刃 禰豆子　PalVerse 竈門禰豆子 バトルスラッシュ R",
    )
    assert not verdict.is_adopted
    assert verdict.exclusion_reason == "goods"


def test_ふつうのカードは落とさない():
    nezuko = FakeCard("A01-021", "竈門禰豆子", "R", "1弾")
    verdict = judge(nezuko, "鬼滅の刃 日輪バトルスラッシュ 竈門禰豆子 R レアカード")
    assert verdict.is_adopted


def test_フィギュアではないと書いてあれば落とさない():
    nezuko = FakeCard("A01-021", "竈門禰豆子", "R", "1弾")
    verdict = judge(
        nezuko,
        "鬼滅の刃 日輪バトルスラッシュ 竈門禰豆子 R カード（フィギュアではありません）",
    )
    assert verdict.is_adopted


# ---------------------------------------------------------------- 技名で弾を見分ける
#
# 2弾の炭治郎パラレルは「ヒノカミ神楽 碧羅の天」、1弾は「水の呼吸 拾ノ型 生生流転」。
# 実際に出ているタイトルをそのまま使う。

PAR1 = FakeCard("A01-002", "竈門炭治郎", "UR", "1弾", is_parallel=True)
PAR2 = FakeCard("A02-002", "竈門炭治郎", "UR", "2弾", is_parallel=True)


def test_技名だけ書いてある2弾の出品は_2弾のパラレルに入る():
    title = "鬼滅の刃 日輪バトルスラッシュ 竈門炭治郎 UR パラレル ヒノカミ神楽 碧羅の天"
    verdict = judge(PAR2, title, ambiguous=True)
    assert verdict.is_adopted, verdict.details
    assert verdict.details["signature"] == "own"


def test_同じ出品は_1弾のパラレルには入らない():
    title = "鬼滅の刃 日輪バトルスラッシュ 竈門炭治郎 UR パラレル ヒノカミ神楽 碧羅の天"
    verdict = judge(PAR1, title, ambiguous=True)
    assert not verdict.is_adopted
    assert verdict.exclusion_reason == "other_series"


def test_技名が碧羅の天だけでも同じ():
    title = "鬼滅の刃 日輪バトルスラッシュ 竈門炭治郎 UR パラレル 碧羅の天"
    assert judge(PAR2, title, ambiguous=True).is_adopted
    assert not judge(PAR1, title, ambiguous=True).is_adopted


def test_1弾の技名が書いてあれば_1弾のパラレルに入る():
    title = "鬼滅の刃 日輪バトルスラッシュ 竈門炭治郎 UR パラレル 水の呼吸 拾ノ型 生生流転"
    assert judge(PAR1, title, ambiguous=True).is_adopted
    assert not judge(PAR2, title, ambiguous=True).is_adopted


def test_技名も弾も書いていなければ_1弾側の無信号デフォルトに入る():
    """card_signatures.SILENT_DEFAULT（2026-10-01、実データで確認）。
    無信号で2弾に紛れ込む例は稀（49件中1件、しかも販売中ではなく成約済み）
    だったため、A01-002だけ無信号を自分とみなしてよいことにした。"""
    title = "鬼滅の刃 日輪バトルスラッシュ 竈門炭治郎 UR パラレル"
    assert judge(PAR1, title, ambiguous=True).is_adopted
    assert not judge(PAR2, title, ambiguous=True).is_adopted


def test_番号が書いてあれば_無信号デフォルトより番号を優先する():
    """無信号デフォルトは「番号も無い」ときだけ効く。2弾の番号が書いてあれば
    通常どおりそちらが勝つ（other_card_id で1弾からは弾かれる）。"""
    title = "鬼滅の刃 日輪バトルスラッシュ A02-002 竈門炭治郎 UR パラレル"
    assert not judge(PAR1, title, ambiguous=True).is_adopted


def test_番号を書き間違えていても_技名が2弾なら1弾には入らない():
    """A01-002 と書いてあるが、技名は2弾（番号の書き間違い）。"""
    title = "鬼滅の刃 日輪バトルスラッシュ A01-002 竈門炭治郎 UR パラレル ヒノカミ神楽 碧羅の天"
    assert not judge(PAR1, title, ambiguous=True).is_adopted


def test_技名の手がかりが無いカードは今までどおり():
    """RENGOKU_2 は組に入っていない。技名が書いてあっても何も変わらない。"""
    title = "鬼滅の刃 日輪バトルスラッシュ 煉獄杏寿郎 UR パラレル 碧羅の天"
    verdict = judge(RENGOKU_2, title)
    assert verdict.details["signature"] is None
