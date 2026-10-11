"""フルアヘッドの販売ページを読んで、相場の無いカードを何枚埋められるかを数える（試験）。

保存はしない。DBには何も書かない。読み取りだけ。

相手: https://pt-fullahead.com/shopbrand/kynbs/ （日輪バトルスラッシュの通常カテゴリ一覧）
  ・検索ページではない。robots.txt は無い（404）。利用規約に転載・自動取得の条項は無い
  ・1ページ約50件、最大4ページ。商品名の先頭にカード番号（A01-001 形式）が入っている
  ・文字コードは EUC-JP

礼儀:
  ・名乗りを付ける（連絡先入り）
  ・ページの取得は5秒あける。1回の実行で4ページだけ
"""

from __future__ import annotations

import argparse
import logging
import re
from dataclasses import dataclass

from sqlalchemy import text

from app.collectors.http import PoliteClient
from app.db import session_scope

logger = logging.getLogger(__name__)

BASE = "https://pt-fullahead.com"
LIST_URL = BASE + "/shopbrand/kynbs/"
USER_AGENT = "kadosoba-price-check (+https://kadosoba.com; contact: wanc0968@gmail.com)"
INTERVAL_SEC = 5.0
MAX_PAGES = 4

ITEM_RE = re.compile(
    r'<span class="itemName">([^<]*)</span>.*?<strong>([^<]*)</strong>(.*?)</span>\s*<div class="item-add-basket">',
    re.S,
)
STOCK_RE = re.compile(r'<span class="M_item-stock[^"]*"[^>]*>([^<]*)</span>')
CARD_ID_RE = re.compile(r"^\s*([AP]\d{2}-\d{3})\s+(.*)$")


@dataclass
class ShopItem:
    card_id: str
    title: str
    price: int
    stock: int | None


def parse_page(html: str) -> list[ShopItem]:
    out: list[ShopItem] = []
    for name, price, rest in ITEM_RE.findall(html):
        m = CARD_ID_RE.match(name.replace("\u3000", " "))
        digits = re.sub(r"[^\d]", "", price)
        if not m or not digits:
            continue
        s = STOCK_RE.search(rest)
        stock = None
        if s:
            n = re.search(r"(\d+)", s.group(1))
            stock = int(n.group(1)) if n else None
        out.append(ShopItem(m.group(1), m.group(2).strip(), int(digits), stock))
    return out


def fetch_all() -> list[ShopItem]:
    items: list[ShopItem] = []
    client = PoliteClient(min_interval_sec=INTERVAL_SEC, user_agent=USER_AGENT)
    try:
        for page in range(1, MAX_PAGES + 1):
            url = LIST_URL if page == 1 else f"{LIST_URL}page{page}/order/"
            try:
                res = client.get(url)
            except Exception as exc:  # noqa: BLE001  弾かれたら、そこで止める（迂回しない）
                logger.warning("page%d を取得できませんでした（ここで止めます）: %s", page, exc)
                break
            html = res.content.decode("euc-jp", errors="replace")
            got = parse_page(html)
            logger.info("page%d: %d件", page, len(got))
            items.extend(got)
            if not got:
                break
    finally:
        client.close()
    return items


def main() -> None:
    argparse.ArgumentParser(description=__doc__).parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)-5s %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)

    items = fetch_all()
    by_id = {i.card_id: i for i in items}
    logger.info("読めた商品 %d件 / カード番号の種類 %d", len(items), len(by_id))

    with session_scope() as db:
        rows = db.execute(text("""
            with newest as (select max(date) d from daily_prices),
            today as (
              select card_pk,
                     max(average_asking_price) ask,
                     max(average_price) sold
                from daily_prices
               where source='yahoo_flea' and condition_grade='all'
                 and date=(select d from newest)
               group by card_pk
            ),
            recent_sold as (
              select card_pk, max(average_price) sold_recent
                from daily_prices
               where source='yahoo_flea' and condition_grade='all'
                 and average_price is not null
                 and date >= (select d from newest) - 14
               group by card_pk
            )
            select c.card_id, c.name, c.rarity, c.is_parallel,
                   t.ask, t.sold, r.sold_recent
              from cards c
              left join today t on t.card_pk=c.id
              left join recent_sold r on r.card_pk=c.id
             where c.is_active and c.card_id is not null
             order by c.card_id
        """)).all()

    def market(r) -> tuple[int | None, str]:
        if r.ask is not None:
            return r.ask, "販売中の平均"
        if r.sold is not None:
            return r.sold, "取引の平均"
        if r.sold_recent is not None:
            return r.sold_recent, "取引の平均（直近）"
        return None, ""

    no_data = [r for r in rows if market(r)[0] is None]
    filled = [r for r in no_data if r.card_id in by_id]
    both = [r for r in rows if market(r)[0] is not None and r.card_id in by_id]

    print()
    print(f"全カード {len(rows)}枚 / いま『データ無』 {len(no_data)}枚")
    print(f"  → フルアヘッドで埋められる: {len(filled)}枚（在庫あり）")
    print(f"  → 埋められない: {len(no_data) - len(filled)}枚")
    print()
    print("── 埋められるカード（データ無 → 参考価格）")
    for r in filled:
        i = by_id[r.card_id]
        print(f"  {r.card_id} {r.name or '':<10} {r.rarity or '?':<3}{'★' if r.is_parallel else ' '}"
              f" {i.price:>6,}円 在庫{i.stock if i.stock is not None else '?'}")

    print()
    print("── 妥当性: フリマ相場がある同じカードと比べる（フルアヘッド ÷ フリマ）")
    ratios = []
    for r in both:
        m, basis = market(r)
        i = by_id[r.card_id]
        ratio = i.price / m if m else 0
        ratios.append(ratio)
        print(f"  {r.card_id} {r.name or '':<10} {r.rarity or '?':<3}{'★' if r.is_parallel else ' '}"
              f" 店{i.price:>7,}円 / フリマ{m:>7,}円（{basis}） 比{ratio:5.2f}")
    if ratios:
        ratios.sort()
        print(f"  比の中央値 {ratios[len(ratios)//2]:.2f} / 最小 {ratios[0]:.2f} / 最大 {ratios[-1]:.2f}（件数 {len(ratios)}）")


if __name__ == "__main__":
    main()
