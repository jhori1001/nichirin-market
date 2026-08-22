"""CSVソースのパース処理の単体テスト。"""

from __future__ import annotations

import datetime as dt

import pytest

from app.collectors import price_source
from app.collectors.price_source import ManualCsvSource

SAMPLE_CSV = """card_id,price,sold_at,title,description,url,external_id
A01-001,1280,2026-08-20,A01-001 竈門炭治郎 UR,,https://example.com/item/a,
A01-001,"1,350円",2026-08-19,A01-001 竈門炭治郎 UR,,https://example.com/item/b,
A01-001,,2026-08-18,壊れた行,,,
badid,900,2026-08-18,card_idが不正,,,
A01-002,5400,,日付なし,,,
"""


@pytest.mark.parametrize(
    "raw,expected",
    [
        ("1280", 1280),
        ("1,280円", 1280),
        ("¥1280", 1280),
        ("￥1,280", 1280),
        (1280, 1280),
        ("", None),
        (None, None),
        ("価格未定", None),
    ],
)
def test_parse_price(raw, expected):
    assert price_source.parse_price(raw) == expected


@pytest.mark.parametrize(
    "raw",
    ["2026-08-20", "2026/08/20", "2026-08-20 12:34:56", "2026-08-20T12:34:56"],
)
def test_parse_datetime_formats(raw):
    parsed = price_source.parse_datetime(raw)
    assert parsed is not None
    assert parsed.date() == dt.date(2026, 8, 20)
    assert parsed.tzinfo is not None


def test_parse_datetime_invalid():
    assert price_source.parse_datetime("きのう") is None
    assert price_source.parse_datetime("") is None


def test_synthesize_external_id_is_stable():
    first = price_source.synthesize_external_id("A01-001", "タイトル", 1280, "2026-08-20")
    second = price_source.synthesize_external_id("A01-001", "タイトル", 1280, "2026-08-20")
    other = price_source.synthesize_external_id("A01-001", "タイトル", 1281, "2026-08-20")
    assert first == second
    assert first != other
    assert len(first) == 32


class _FakeCard:
    def __init__(self, card_id: str) -> None:
        self.card_id = card_id


def test_manual_csv_source(tmp_path):
    csv_path = tmp_path / "sales.csv"
    csv_path.write_text(SAMPLE_CSV, encoding="utf-8-sig")

    source = ManualCsvSource(csv_path)

    # 価格なし / card_id不正 の2行はスキップされる
    assert len(source.skipped_rows) == 2
    assert source.card_ids == {"A01-001", "A01-002"}

    items = source.fetch_sold_items(_FakeCard("A01-001"), limit=10)
    assert len(items) == 2
    # 新しい順
    assert items[0].price == 1280
    assert items[1].price == 1350
    # external_id 未指定なので自動生成される
    assert all(item.external_id for item in items)


def test_manual_csv_source_limit(tmp_path):
    csv_path = tmp_path / "sales.csv"
    csv_path.write_text(SAMPLE_CSV, encoding="utf-8-sig")
    source = ManualCsvSource(csv_path)
    assert len(source.fetch_sold_items(_FakeCard("A01-001"), limit=1)) == 1


def test_manual_csv_source_unknown_card(tmp_path):
    csv_path = tmp_path / "sales.csv"
    csv_path.write_text(SAMPLE_CSV, encoding="utf-8-sig")
    source = ManualCsvSource(csv_path)
    assert source.fetch_sold_items(_FakeCard("Z99-999"), limit=10) == []


def test_manual_csv_source_requires_card_id_column(tmp_path):
    csv_path = tmp_path / "bad.csv"
    csv_path.write_text("price,title\n100,x\n", encoding="utf-8-sig")
    with pytest.raises(ValueError):
        ManualCsvSource(csv_path)


def test_manual_csv_source_missing_file(tmp_path):
    with pytest.raises(FileNotFoundError):
        ManualCsvSource(tmp_path / "nope.csv")
