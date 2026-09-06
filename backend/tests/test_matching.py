"""商品判定スコアの単体テスト（設計書 10章）。"""

from __future__ import annotations

from app.services import matching
from app.services.matching import CardCriteria

TANJIRO = CardCriteria(card_id="A01-001", name="竈門炭治郎", rarity="UR", is_parallel=False)
TANJIRO_PARALLEL = CardCriteria(
    card_id="A01-002", name="竈門炭治郎", rarity="UR", is_parallel=True
)


def evaluate(criteria: CardCriteria, title: str, description: str | None = None):
    return matching.evaluate(criteria, title=title, description=description)


def test_clean_single_card_is_adopted():
    result = evaluate(TANJIRO, "鬼滅の刃 日輪バトルスラッシュ A01-001 竈門炭治郎 UR")
    # カードID60 + カード名20 + レアリティ10
    assert result.score == 90
    assert result.is_adopted is True
    assert result.exclusion_reason is None


def test_card_id_only_is_below_threshold():
    # カードIDだけ（60点）ではしきい値70に届かない = precision優先
    result = evaluate(TANJIRO, "日輪バトルスラッシュ A01-001")
    assert result.score == 60
    assert result.is_adopted is False
    assert result.exclusion_reason == "low_score"


def test_name_and_rarity_without_card_id_is_accepted():
    """番号が無くても、名前とレアリティが揃えば採用する。

    当初は「番号なしは除外」にしていたが、実測すると出品者の約7割は
    カード番号を書かない（A01-008で 30件 vs 100件）。除外し続けると
    取引の大半が見えず、相場が実勢からずれる。

    このセットでは「名前＋レアリティ＋パラレル区分」が60枚すべてで
    重複しないため、番号が無くてもカードは一意に決まる。
    別カードの番号が混ざっていれば other_card_id で落ちる。
    """
    result = evaluate(TANJIRO, "日輪バトルスラッシュ 竈門炭治郎 UR")
    assert result.is_adopted is True
    assert result.details["identified_without_id"] is True


def test_name_only_without_rarity_is_rejected():
    """名前だけでは足りない。レアリティ違いを拾ってしまうため。"""
    result = evaluate(TANJIRO, "日輪バトルスラッシュ 竈門炭治郎")
    assert result.is_adopted is False


def test_other_card_id_dominates():
    result = evaluate(TANJIRO, "日輪バトルスラッシュ A01-001 A01-002 A01-003 3枚セット")
    assert result.is_adopted is False
    assert result.exclusion_reason == "other_card"


def test_set_keyword_excludes():
    result = evaluate(TANJIRO, "A01-001 竈門炭治郎 UR セット")
    assert result.score == 40  # 90 - 50
    assert result.is_adopted is False
    assert result.exclusion_reason == "set"


def test_negated_set_keyword_is_not_penalized():
    # 「セットではありません」で減点してしまうと、単品の良質な出品を落としてしまう
    result = evaluate(TANJIRO, "A01-001 竈門炭治郎 UR", "セットではありません。単品です。")
    assert result.score == 90
    assert result.is_adopted is True


def test_single_sheet_is_not_bulk():
    result = evaluate(TANJIRO, "A01-001 竈門炭治郎 UR", "1枚のみの出品です")
    assert result.score == 90
    assert result.is_adopted is True


def test_multiple_sheets_is_bulk():
    result = evaluate(TANJIRO, "A01-001 竈門炭治郎 UR 3枚")
    assert result.score == 40  # 90 - 50
    assert result.exclusion_reason == "bulk"


def test_complete_set_excluded():
    result = evaluate(TANJIRO, "A01-001 竈門炭治郎 UR コンプリート")
    assert result.is_adopted is False
    assert result.exclusion_reason == "complete"


def test_parallel_mismatch_is_immediate_exclusion():
    result = evaluate(TANJIRO, "A01-001 竈門炭治郎 UR＊ パラレル")
    assert result.is_adopted is False
    assert result.exclusion_reason == "parallel_mismatch"
    assert result.score == 0


def test_parallel_card_requires_parallel_listing():
    ok = evaluate(TANJIRO_PARALLEL, "A01-002 竈門炭治郎 UR＊ パラレル")
    assert ok.is_adopted is True

    ng = evaluate(TANJIRO_PARALLEL, "A01-002 竈門炭治郎 UR")
    assert ng.exclusion_reason == "parallel_mismatch"


def test_rarity_mismatch_is_immediate_exclusion():
    result = evaluate(TANJIRO, "A01-001 竈門炭治郎 SR")
    assert result.is_adopted is False
    assert result.exclusion_reason == "rarity_mismatch"


def test_rarity_mismatch_can_be_disabled():
    result = matching.evaluate(
        TANJIRO,
        title="A01-001 竈門炭治郎 SR",
        rarity_mismatch_excludes=False,
    )
    # 除外はされないが、レアリティ加点も入らない
    assert result.score == 80
    assert result.is_adopted is True


def test_custom_threshold_and_weights():
    result = matching.evaluate(
        TANJIRO,
        title="日輪バトルスラッシュ A01-001",
        weights={"card_id": 100},
        threshold=90,
    )
    assert result.score == 100
    assert result.is_adopted is True


def test_image_bonus_applies_when_distance_is_small():
    result = matching.evaluate(
        TANJIRO,
        title="日輪バトルスラッシュ A01-001",
        image_hamming_distance=3,
    )
    assert result.score == 80  # 60 + 画像20
    assert result.is_adopted is True


def test_image_bonus_skipped_when_distance_is_large():
    result = matching.evaluate(
        TANJIRO,
        title="日輪バトルスラッシュ A01-001",
        image_hamming_distance=30,
    )
    assert result.score == 60
    assert result.is_adopted is False


def test_decorative_stars_are_not_parallel():
    """実データ回帰: 出品者が★を区切りに使っている通常版を、パラレルと誤判定しない。

    Yahoo!フリマの実際の出品タイトル。以前は parallel_mismatch で除外していた。
    """
    result = evaluate(TANJIRO, "★鬼滅の刃　日輪バトルスラッシュ★UR★UR★A01-001★竈門炭治郎★B★")
    assert result.exclusion_reason != "parallel_mismatch"
    assert result.is_adopted is True


def test_official_parallel_notation_is_still_detected():
    """公式表記の UR＊ は引き続きパラレルとして扱う。"""
    result = evaluate(TANJIRO, "A01-002 竈門炭治郎 UR＊")
    assert result.exclusion_reason == "parallel_mismatch"
