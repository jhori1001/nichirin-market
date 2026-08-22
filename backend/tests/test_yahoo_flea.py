"""Yahoo!フリマのHTMLパースと、robots.txt 遵守ガードのテスト。

フィクスチャは実際に取得したページから項目を絞って作ったもの（tests/fixtures/）。
ページ構造が変わったらここが落ちる。
"""

from __future__ import annotations

from pathlib import Path

import pytest

from app.collectors.yahoo_flea import (
    ALLOWED_SEARCH_PARAMS,
    YahooFleaCollector,
    YahooFleaError,
    parse_item_html,
    parse_search_html,
)
from app.services import matching

FIXTURES = Path(__file__).parent / "fixtures"


def read(name: str) -> str:
    return (FIXTURES / name).read_text(encoding="utf-8")


# ---------------------------------------------------------------- 検索


def test_parse_search_html():
    result = parse_search_html(read("yahoo_flea_search.html"), "A01-001 竈門炭治郎 日輪バトルスラッシュ")
    assert result.total_available == 34
    assert result.total_returned == 3
    assert len(result.listings) == 3

    first = result.listings[0]
    assert first.item_id == "z662334726"
    assert first.price == 3000
    assert first.status == "OPEN"
    assert first.is_open is True
    assert first.url == "https://paypayfleamarket.yahoo.co.jp/item/z662334726"


def test_search_listings_have_titles_and_prices():
    result = parse_search_html(read("yahoo_flea_search.html"), "dummy")
    for listing in result.listings:
        assert listing.title
        assert listing.price > 0
        assert listing.item_id


def test_parse_search_html_rejects_broken_page():
    with pytest.raises(YahooFleaError):
        parse_search_html("<html><body>no next data</body></html>", "dummy")


# ---------------------------------------------------------------- 商品ページ


def test_parse_item_open():
    item = parse_item_html(read("yahoo_flea_item_open.html"), "z666178906")
    assert item.item_id == "z666178906"
    assert item.status == "OPEN"
    assert item.is_open is True
    assert item.is_sold is False
    assert item.price == 2000


def test_parse_item_sold():
    item = parse_item_html(read("yahoo_flea_item_sold.html"), "z666178906")
    assert item.is_sold is True
    assert item.is_open is False


def test_parse_item_rejects_broken_page():
    with pytest.raises(YahooFleaError):
        parse_item_html("<html><body>nope</body></html>", "x")


# ---------------------------------------------------------------- robots.txt ガード


class _NeverCalledClient:
    def get(self, *args, **kwargs):  # pragma: no cover - 呼ばれたらテスト失敗
        raise AssertionError("禁止パラメータなのにリクエストが飛んだ")

    def close(self):
        pass


@pytest.mark.parametrize(
    "param",
    ["sold", "sort", "order", "conditions", "specs", "open", "minPrice", "maxPrice", "showFilter"],
)
def test_forbidden_search_params_are_blocked(param):
    """robots.txt で Disallow されているパラメータは、送信前に弾く。"""
    collector = YahooFleaCollector(client=_NeverCalledClient())
    with pytest.raises(YahooFleaError) as exc:
        collector._get("https://paypayfleamarket.yahoo.co.jp/search/x", {param: "1"})
    assert param in str(exc.value)


def test_page_param_is_allowed():
    assert "page" in ALLOWED_SEARCH_PARAMS
    assert "sold" not in ALLOWED_SEARCH_PARAMS


# ---------------------------------------------------------------- 実タイトルでの判定


TANJIRO = matching.CardCriteria(
    card_id="A01-001", name="竈門炭治郎", rarity="UR", is_parallel=False
)


def test_real_titles_are_judged_correctly():
    """実際にYahoo!フリマに出ていたタイトルで、判定が意図どおり効くか。"""
    result = parse_search_html(read("yahoo_flea_search.html"), "dummy")
    verdicts = {
        listing.item_id: matching.evaluate(TANJIRO, title=listing.title)
        for listing in result.listings
    }

    # 24枚セット → まとめ売りとして除外されるべき
    bundle = verdicts["z662334726"]
    assert bundle.is_adopted is False
    assert bundle.exclusion_reason in {"set", "bulk"}

    # 単品の2件は採用されるべき
    assert verdicts["u1241332537"].is_adopted is True
    assert verdicts["v1236519483"].is_adopted is True
