"""CSV → 判定 → 除外 → 外れ値除去 → 相場 までの通し確認（DBなし）。

同梱のサンプルCSV（data/sales_import_sample.csv）をそのまま使う。
バッチが実際に通す道筋と同じ順序で関数を呼んでいるので、
「どの商品がなぜ落ちたか」が変わったらこのテストが落ちる。
"""

from __future__ import annotations

from pathlib import Path

import pytest

from app.collectors.price_source import ManualCsvSource
from app.services import matching, pricing

SAMPLE_CSV = Path(__file__).resolve().parents[1] / "data" / "sales_import_sample.csv"

TANJIRO = matching.CardCriteria(
    card_id="A01-001", name="竈門炭治郎", rarity="UR", is_parallel=False
)
TANJIRO_PARALLEL = matching.CardCriteria(
    card_id="A01-002", name="竈門炭治郎", rarity="UR", is_parallel=True
)


@pytest.fixture(scope="module")
def source() -> ManualCsvSource:
    return ManualCsvSource(SAMPLE_CSV)


class _Card:
    def __init__(self, card_id: str) -> None:
        self.card_id = card_id


def _judge(criteria, items):
    adopted, excluded = [], {}
    for item in items:
        result = matching.evaluate(
            criteria, title=item.title, description=item.description
        )
        if result.is_adopted:
            adopted.append(item)
        else:
            excluded[item.price] = result.exclusion_reason
    return adopted, excluded


def test_sample_csv_loads_cleanly(source):
    assert source.skipped_rows == []
    assert source.card_ids == {"A01-001", "A01-002"}


def test_set_listing_is_excluded(source):
    items = source.fetch_sold_items(_Card("A01-001"), limit=30)
    assert len(items) == 4

    adopted, excluded = _judge(TANJIRO, items)
    assert len(adopted) == 3
    # 他カードIDが混ざった4,800円のセット品だけが落ちる
    assert excluded == {4800: "other_card"}


def test_price_stats_from_sample(source):
    items = source.fetch_sold_items(_Card("A01-001"), limit=30)
    adopted, _ = _judge(TANJIRO, items)

    # 新しい順に並んでいることを確認してから相場計算に渡す
    prices = [item.price for item in adopted]
    assert prices == [1280, 1350, 1180]

    stats = pricing.compute_price_stats(prices, pricing.PricingConfig())
    assert stats.median_price == 1280   # ← これが「現在相場」
    assert stats.average_price == 1270  # 平均は補助情報
    assert stats.min_price == 1180
    assert stats.max_price == 1350
    assert stats.sample_count == 3
    # 3件しかないので外れ値除去はスキップされる
    assert stats.outlier_count == 0


def test_parallel_card_is_separated(source):
    items = source.fetch_sold_items(_Card("A01-002"), limit=30)
    assert len(items) == 1

    adopted, _ = _judge(TANJIRO_PARALLEL, items)
    assert [item.price for item in adopted] == [5400]

    # 同じ商品を通常版カードの候補として評価すると弾かれる
    _, excluded = _judge(TANJIRO, items)
    assert excluded == {5400: "parallel_mismatch"}
