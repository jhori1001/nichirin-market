"""カード番号が書かれていない出品を、取り違えずに拾えるか。

■ なぜ必要か
実測（2026-09-06、Yahoo!フリマ）:

    「A01-008 冨岡義勇 日輪バトルスラッシュ パラレル」 →  30件
    「冨岡義勇 日輪バトルスラッシュ パラレル」        → 100件

出品者の約7割はカード番号を書かない。番号を検索条件にすると
取引の大半が見えなくなるため、名前・レアリティ・パラレル区分で
特定する経路を用意している。

このセットでは「名前＋レアリティ＋パラレル区分」の組み合わせが
60枚すべてで重複しないため、番号が無くてもカードは一意に決まる。
"""

from __future__ import annotations

import pytest

from app.services import matching
from app.services.matching import CardCriteria

PARALLEL = CardCriteria(card_id="A01-008", name="冨岡義勇", rarity="UR", is_parallel=True)
NORMAL = CardCriteria(card_id="A01-007", name="冨岡義勇", rarity="UR", is_parallel=False)
TANJIRO = CardCriteria(card_id="A01-001", name="竈門炭治郎", rarity="UR", is_parallel=True)


@pytest.mark.parametrize(
    "title, criteria, note",
    [
        ("A01-008 冨岡義勇 UR パラレル", PARALLEL, "番号あり（従来どおり）"),
        ("冨岡義勇 UR パラレル 日輪バトルスラッシュ", PARALLEL, "番号なし"),
        ("鬼滅の刃 日輪バトルスラッシュ 冨岡義勇 UR★ パラレル", PARALLEL, "★は区切り記号"),
        ("UR パラレル 富岡義勇 日輪バトルスラッシュ", PARALLEL, "誤字『富岡』"),
        ("竃門炭治郎 UR パラレル 日輪バトルスラッシュ", TANJIRO, "異体字『竃門』"),
        ("冨岡義勇 UR 日輪バトルスラッシュ", NORMAL, "通常版"),
    ],
)
def test_adopted(title, criteria, note):
    result = matching.evaluate(criteria, title=title)
    assert result.is_adopted, f"{note}: {result.exclusion_reason} score={result.score}"


@pytest.mark.parametrize(
    "title, criteria, reason, note",
    [
        ("冨岡義勇 UR 日輪バトルスラッシュ", PARALLEL, "parallel_mismatch", "通常版をパラレルに混ぜない"),
        ("冨岡義勇 UR パラレル", NORMAL, "parallel_mismatch", "パラレルを通常版に混ぜない"),
        ("冨岡義勇 SR 日輪バトルスラッシュ", PARALLEL, "parallel_mismatch", "レアリティ違い"),
        ("A01-001 竈門炭治郎 UR パラレル", PARALLEL, "other_card", "別カードの番号がある"),
        ("冨岡義勇 UR パラレル 2枚セット", PARALLEL, "set", "セット売り"),
        ("日輪バトルスラッシュ UR パラレル まとめ", PARALLEL, "bulk", "まとめ売り"),
        ("胡蝶しのぶ UR パラレル 日輪バトルスラッシュ", PARALLEL, "low_score", "別のカード名"),
        ("冨岡義勇 UR パラレル 日輪バトルスラッシュ", TANJIRO, "low_score", "他カードとして拾わない"),
    ],
)
def test_excluded(title, criteria, reason, note):
    result = matching.evaluate(criteria, title=title)
    assert not result.is_adopted, f"{note}: 誤って採用された score={result.score}"
    assert result.exclusion_reason == reason, note


def test_id_still_wins_over_name_only():
    """番号ありのほうが高い点になること。

    1つの出品が複数カードの検索に当たったとき、点数の高いほうが
    紐づけを勝ち取る仕組みなので、番号ありが優先される必要がある。
    """
    with_id = matching.evaluate(PARALLEL, title="A01-008 冨岡義勇 UR パラレル")
    without_id = matching.evaluate(PARALLEL, title="冨岡義勇 UR パラレル")
    assert with_id.score > without_id.score
