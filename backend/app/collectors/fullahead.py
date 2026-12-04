"""フルアヘッド（pt-fullahead.com）の日輪バトルスラッシュ販売一覧を読む。

  https://pt-fullahead.com/shopbrand/kynbs/    通常のカテゴリ一覧（検索ではない）

確かめたこと（2026-09-21）
  ・robots.txt は無い（404）。利用規約に転載・自動取得の条項は無い（許可の明記も無い）
  ・GitHub のサーバーから普通に開ける（Cloudflare 等の確認は出ない）
  ・1ページ約50件・最大4ページ。商品名の先頭にカード番号（A01-001）が入っている
  ・文字コードは EUC-JP
  ・プロモカード（P01-001形式）も同じ並びで出る可能性があるため、番号の
    頭文字はA/P両方を許す（2026-10-11）

礼儀
  ・名乗りを付ける（連絡先入り）。偽装しない
  ・1回の実行で4ページだけ。5秒あける
  ・弾かれたら（403 など）そこで止める。迂回しない
"""

from __future__ import annotations

import logging
import re
from dataclasses import dataclass

from app.collectors.http import PoliteClient

logger = logging.getLogger(__name__)

SHOP = "fullahead"
SHOP_LABEL = "フルアヘッド"
BASE = "https://pt-fullahead.com"
LIST_URL = BASE + "/shopbrand/kynbs/"
USER_AGENT = "kadosoba-price-check (+https://kadosoba.com; contact: wanc0968@gmail.com)"
INTERVAL_SEC = 5.0
# 1ページ約50件。3弾（2026-12-03）で180枚を超え、4ページ目が満杯のまま打ち切っていた
# （3弾の一部に店の値段が付かなかった）。余裕を持って10ページまで読み、空のページか、
# 前のページと同じ商品しか無いページで止める
MAX_PAGES = 10

_ITEM_RE = re.compile(
    r'<a href="([^"]*)">\s*<span class="itemImg">.*?<span class="itemName">([^<]*)</span>\s*</a>'
    r'\s*<span class="itemPrice">\s*<strong>([^<]*)</strong>(.*?)</span>\s*<div class="item-add-basket">',
    re.S,
)
_STOCK_RE = re.compile(r'<span class="M_item-stock[^"]*"[^>]*>([^<]*)</span>')
_CARD_ID_RE = re.compile(r"^\s*([AP]\d{2}-\d{3})\s+(.*)$")


@dataclass(frozen=True)
class ShopItem:
    card_id: str
    title: str
    price: int
    stock: int | None
    url: str | None


def parse_page(html: str) -> list[ShopItem]:
    """1ページぶんの商品を読む。カード番号の無い商品・価格の読めない商品は飛ばす。"""
    out: list[ShopItem] = []
    for href, name, price, rest in _ITEM_RE.findall(html):
        m = _CARD_ID_RE.match(name.replace("　", " "))
        digits = re.sub(r"[^\d]", "", price)
        if not m or not digits:
            continue
        stock = None
        s = _STOCK_RE.search(rest)
        if s:
            n = re.search(r"(\d+)", s.group(1))
            stock = int(n.group(1)) if n else None
        url = href if href.startswith("http") else (BASE + href if href.startswith("/") else None)
        out.append(ShopItem(m.group(1), m.group(2).strip(), int(digits), stock, url))
    return out


def fetch_all() -> tuple[list[ShopItem], bool]:
    """全ページを読む。(商品, 最後まで読めたか) を返す。

    途中で弾かれたら、読めたところまでを返して complete=False にする。
    complete=False のときは「一覧に無い＝在庫が無い」とは言えないので、
    呼び出し側は何も保存しない。
    """
    items: list[ShopItem] = []
    complete = True
    client = PoliteClient(min_interval_sec=INTERVAL_SEC, user_agent=USER_AGENT)
    try:
        for page in range(1, MAX_PAGES + 1):
            url = LIST_URL if page == 1 else f"{LIST_URL}page{page}/order/"
            try:
                res = client.get(url)
            except Exception as exc:  # noqa: BLE001
                logger.warning("フルアヘッド page%d を取得できません（ここで止めます）: %s", page, exc)
                complete = False
                break
            got = parse_page(res.content.decode("euc-jp", errors="replace"))
            logger.info("フルアヘッド page%d: %d件", page, len(got))
            if not got:
                # 想定より早く空になった。読み方が変わった可能性があるので、完全とは言わない
                complete = page > 1
                break
            # 最後のページを過ぎると、同じ商品を返すことがある。新しい商品が無ければ終わり
            seen = {(x.card_id, x.title, x.price) for x in items}
            if page > 1 and all((x.card_id, x.title, x.price) in seen for x in got):
                logger.info("フルアヘッド page%d は前のページと同じ商品だけなので、ここで終わり", page)
                break
            items.extend(got)
        else:
            # 上限まで読んでもまだ商品があった。全部読めていない可能性がある
            logger.warning("フルアヘッド %dページまで読んでもまだ続いています", MAX_PAGES)
            complete = False
    finally:
        client.close()
    return items, complete
