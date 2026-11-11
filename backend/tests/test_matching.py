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


def test_multiple_other_names_is_bulk():
    """他カードのキャラ名が2つ以上並んでいたら、まとめ売りとみなす。

    実データ（A01-011 として採用されていた 4,500円の出品）:
      「★送料無料★1枚型番違いなので注意★ 日輪バトルスラッシュ 鬼滅の刃
        UR 炭治郎 禰豆子 伊之助 善逸 義勇 しのぶ」

    「セット」「まとめ」「◯枚」のどれも書いていないため、
    従来の減点キーワードでは落とせなかった。
    """
    criteria = CardCriteria(
        card_id="A01-011",
        name="累",
        rarity="UR",
        is_parallel=False,
        other_names=("竈門炭治郎", "竈門禰豆子", "嘴平伊之助", "我妻善逸", "冨岡義勇", "胡蝶しのぶ"),
    )
    result = evaluate(criteria, "日輪バトルスラッシュ 鬼滅の刃 UR 炭治郎 禰豆子 伊之助 善逸 義勇 しのぶ")
    assert result.is_adopted is False


def test_single_other_name_is_dropped():
    """他のカード名が1つでもあれば落とす。

    枚数もセットとも書かずに2枚売る出品が多く（本番データで124件）、
    1枚ぶんの値段として相場に入っていたため。
    """
    criteria = CardCriteria(
        card_id="A01-007",
        name="冨岡義勇",
        rarity="UR",
        is_parallel=False,
        other_names=("胡蝶しのぶ", "竈門炭治郎"),
    )
    result = evaluate(criteria, "冨岡義勇 UR 日輪バトルスラッシュ 胡蝶しのぶ")
    assert result.is_adopted is False
    assert result.exclusion_reason == "other_names"


def test_other_name_inside_own_name_is_ignored():
    """自分の名前の一部になっている名前は数えない。

    「累に刻まれた剣士」には必ず「累」が含まれるので、
    そのままだと自分自身のせいで落ちてしまう。
    """
    criteria = CardCriteria(
        card_id="A01-046",
        name="累に刻まれた剣士",
        rarity="C",
        is_parallel=False,
        other_names=("累", "冨岡義勇"),
    )
    result = evaluate(criteria, "鬼滅の刃 日輪バトルスラッシュ カード C 累に刻まれた剣士")
    assert result.is_adopted is True


def test_two_rarities_in_title_is_dropped():
    """レアリティが2種類書いてあれば複数枚とみなす。

    1枚のカードのレアリティは1つしかない（本番データで248件）。
    """
    criteria = CardCriteria(
        card_id="A01-012",
        name="竈門炭治郎",
        rarity="SR",
        is_parallel=False,
    )
    result = evaluate(criteria, "鬼滅の刃 日輪バトルスラッシュ 竈門炭治郎 SR R C")
    assert result.is_adopted is False
    assert result.exclusion_reason == "bulk"


def test_single_rarity_is_kept():
    """レアリティが1種類だけなら今までどおり採用する。"""
    criteria = CardCriteria(
        card_id="A01-012",
        name="竈門炭治郎",
        rarity="SR",
        is_parallel=False,
    )
    result = evaluate(criteria, "鬼滅の刃 日輪バトルスラッシュ 竈門炭治郎 SR")
    assert result.is_adopted is True


def test_locotest_promo_is_dropped():
    """ロケテスト限定の別刷りは落とす。

    番号もレアリティも通常版と同じだが、値段の桁が違う
    （SR 冨岡義勇で通常 1,000円前後に対して 49,800円）。
    """
    criteria = CardCriteria(
        card_id="A01-016",
        name="冨岡義勇",
        rarity="SR",
        is_parallel=False,
    )
    result = evaluate(criteria, "冨岡義勇 日輪バトルスラッシュ SR 鬼滅の刃 ロケテスト プロモ")
    assert result.is_adopted is False
    assert result.exclusion_reason == "promo"


def test_normal_sr_is_kept():
    """通常のSRは今までどおり採用する。"""
    criteria = CardCriteria(
        card_id="A01-016",
        name="冨岡義勇",
        rarity="SR",
        is_parallel=False,
    )
    result = evaluate(criteria, "鬼滅の刃 日輪バトルスラッシュ 冨岡義勇 SR 初版")
    assert result.is_adopted is True


# ---- 同じ名前のプロモが2種類（2026-11-11、冨岡義勇のキャンペーン版・配布版）

CAMPAIGN = "冨岡義勇（プロモ）"
HAIFU = "冨岡義勇（配布プロモ）"


def _promo(title, label):
    return matching.evaluate_promo(title=title, card_name="冨岡義勇", card_label=label)


def test_promo_variant_campaign_by_number_and_word():
    for title in (
        "鬼滅の刃 日輪バトルスラッシュ 冨岡義勇 PR P02-003 キャンペーン",
        "冨岡義勇 PR 限定品 非売品 Ｐ０２－００３ プロモ",
        "冨岡義勇 PR プロモ NOT FOR SALE",
    ):
        assert _promo(title, CAMPAIGN).is_adopted
        assert _promo(title, HAIFU).exclusion_reason == matching.OTHER_PROMO_REASON


def test_promo_variant_haifu_by_memory_card():
    for title in (
        "鬼滅の刃 日輪バトルスラッシュ 冨岡義勇 PR おためしメモリーカード",
        "鬼滅の刃日輪バトルスラッシュ 配布カード1枚 / 冨岡義勇PR",
        "冨岡義勇 PR P01-004",
    ):
        assert _promo(title, HAIFU).is_adopted
        assert _promo(title, CAMPAIGN).exclusion_reason == matching.OTHER_PROMO_REASON


def test_promo_variant_undecidable_goes_nowhere():
    title = "鬼滅の刃 日輪バトルスラッシュ 冨岡義勇 PR"
    assert _promo(title, CAMPAIGN).exclusion_reason == matching.AMBIGUOUS_PROMO_REASON
    assert _promo(title, HAIFU).exclusion_reason == matching.AMBIGUOUS_PROMO_REASON


def test_promo_without_variants_is_unchanged():
    v = matching.evaluate_promo(
        title="竈門禰豆子 PR プロモ", card_name="竈門禰豆子", card_label="竈門禰豆子（プロモ）"
    )
    assert v.is_adopted


def test_promo_variant_old_listing_without_marker_is_campaign():
    import datetime as dt

    jst = dt.timezone(dt.timedelta(hours=9))
    title = "鬼滅の刃 日輪バトルスラッシュ 冨岡義勇 PR プロモカード"
    old = dt.datetime(2026, 10, 19, 12, tzinfo=jst)
    new = dt.datetime(2026, 11, 9, 12, tzinfo=jst)
    v = matching.evaluate_promo(
        title=title, card_name="冨岡義勇", card_label=CAMPAIGN, first_seen_at=old
    )
    assert v.is_adopted
    v = matching.evaluate_promo(
        title=title, card_name="冨岡義勇", card_label=HAIFU, first_seen_at=old
    )
    assert v.exclusion_reason == matching.OTHER_PROMO_REASON
    v = matching.evaluate_promo(
        title=title, card_name="冨岡義勇", card_label=CAMPAIGN, first_seen_at=new
    )
    assert v.exclusion_reason == matching.AMBIGUOUS_PROMO_REASON
    # 配布版の手がかりがあれば、古くても配布版
    v = matching.evaluate_promo(
        title=title + " おためしメモリーカード", card_name="冨岡義勇",
        card_label=HAIFU, first_seen_at=old,
    )
    assert v.is_adopted
