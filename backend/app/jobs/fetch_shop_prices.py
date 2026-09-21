"""カードショップの販売価格を取って、shop_prices に保存する。

    python -m app.jobs.fetch_shop_prices

毎日1回。いまはフルアヘッドだけ（collectors/fullahead.py）。
画面は「フリマの相場が無いカード」にだけ、これを「ショップ参考価格」として出す。

保存のしかた
  ・在庫のある商品だけ、今日の日付で1行ずつ保存（同じ日は上書き）
  ・在庫が無い、または一覧に無いカードは行を作らない
    → 画面は最新の日付の行だけを見るので、その日の値段が消える
  ・最後まで読めなかった日（弾かれた等）は、何も保存しない
    → 画面は古い日付の行を出さないので、「データ無」に戻る
"""

from __future__ import annotations

import datetime as dt
import logging

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from app.collectors import fullahead
from app.config import settings
from app.db import session_scope
from app.models import Card, ShopPrice

logger = logging.getLogger(__name__)

JST = dt.timezone(dt.timedelta(hours=9))


def run() -> dict[str, int]:
    items, complete = fullahead.fetch_all()
    stats = {"読めた商品": len(items), "保存": 0, "在庫なし": 0, "カード不明": 0}

    if not complete:
        logger.warning("最後まで読めなかったので、今日は何も保存しません")
        stats["最後まで読めた"] = 0
        return stats
    stats["最後まで読めた"] = 1

    today = dt.datetime.now(JST).date()
    with session_scope() as db:
        pks = {
            card_id: pk
            for pk, card_id in db.execute(
                select(Card.id, Card.card_id).where(Card.card_id.is_not(None))
            )
        }
        rows = []
        for item in items:
            pk = pks.get(item.card_id)
            if pk is None:
                stats["カード不明"] += 1
                continue
            if item.stock is not None and item.stock <= 0:
                stats["在庫なし"] += 1
                continue
            rows.append(
                {
                    "card_pk": pk,
                    "shop": fullahead.SHOP,
                    "date": today,
                    "price": item.price,
                    "stock": item.stock,
                    "url": item.url,
                }
            )
        if rows:
            stmt = insert(ShopPrice).values(rows)
            stmt = stmt.on_conflict_do_update(
                constraint="uq_shop_prices_card_shop_date",
                set_={
                    "price": stmt.excluded.price,
                    "stock": stmt.excluded.stock,
                    "url": stmt.excluded.url,
                    "fetched_at": dt.datetime.now(dt.timezone.utc),
                },
            )
            db.execute(stmt)
        stats["保存"] = len(rows)
    return stats


def main() -> None:
    logging.basicConfig(
        level=settings.log_level, format="%(asctime)s %(levelname)-5s [%(name)s] %(message)s"
    )
    logging.getLogger("httpx").setLevel(logging.WARNING)
    for key, value in run().items():
        print(f"{key:12s}: {value}")


if __name__ == "__main__":
    main()
