"""カードショップの販売価格を取って、shop_prices に保存する。

    python -m app.jobs.fetch_shop_prices

毎日1回。いまはフルアヘッドだけ（collectors/fullahead.py）。
画面は「フリマの相場が無いカード」にだけ、これを「ショップ参考価格」として出す。

保存のしかた
  ・一覧に載っていた商品は、在庫の有無にかかわらず今日の日付で1行ずつ保存
    （同じ日は上書き）。在庫0の行も stock=0 で保存し、画面に「在庫なし」を
    出せるようにする（2026-10-02。以前は在庫0を丸ごと捨てていて、
    「一覧に無い」のと見分けが付かなかった）
  ・一覧に無いカード（店がそもそも扱っていない）は行を作らない
    → 画面は最新の日付の行だけを見るので、その日の値段が消える
  ・最後まで読めなかった日（弾かれた等）は、価格は何も保存しない
    → 画面は古い日付の行を出さないので、「データ無」に戻る
  ・その日の取得が最後まで読めたかは、価格とは別に shop_fetch_logs に必ず残す
    （行が無い日が「一覧に無い」のか「取得に失敗した」のかを、あとで区別するため。
      将来グラフにするとき、線を途切れさせる理由になる）
  ・価格の行は日ごとに残り続ける（消さない）。1日1回の取得で、履歴が積み上がる
"""

from __future__ import annotations

import datetime as dt
import logging

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from app.collectors import fullahead
from app.config import settings
from app.db import session_scope
from app.models import Card, ShopFetchLog, ShopPrice

logger = logging.getLogger(__name__)

JST = dt.timezone(dt.timedelta(hours=9))


def _log_fetch(db, day: dt.date, *, complete: bool, items: int, in_stock: int) -> None:
    """その日の取得の結果を残す。同じ日に2回流したら、あとのほうで上書きする。

    ただし、最後まで読めた記録を、あとから失敗した記録で上書きしない
    （朝に成功したのに、夕方の失敗で「その日は失敗」に見えてしまうのを防ぐ）。
    """
    stmt = insert(ShopFetchLog).values(
        shop=fullahead.SHOP, date=day, complete=complete, items=items, in_stock=in_stock
    )
    stmt = stmt.on_conflict_do_update(
        constraint="uq_shop_fetch_logs_shop_date",
        set_={
            "complete": ShopFetchLog.complete | stmt.excluded.complete,
            # "items" は ColumnCollection 自身が持つメソッド名 items() と衝突するため、
            # 属性アクセス（.items）だと束縛メソッドが入ってしまう。添字で取る
            "items": stmt.excluded["items"],
            "in_stock": stmt.excluded.in_stock,
            "fetched_at": dt.datetime.now(dt.timezone.utc),
        },
        # 成功済みの日に、失敗した取得が来たら、何も変えない
        where=(stmt.excluded.complete.is_(True)) | (ShopFetchLog.complete.is_(False)),
    )
    db.execute(stmt)


def run() -> dict[str, int]:
    items, complete = fullahead.fetch_all()
    stats = {"読めた商品": len(items), "保存": 0, "在庫なし": 0, "カード不明": 0}

    today = dt.datetime.now(JST).date()

    if not complete:
        logger.warning("最後まで読めなかったので、今日は価格を保存しません（取得の記録だけ残します）")
        stats["最後まで読めた"] = 0
        with session_scope() as db:
            _log_fetch(db, today, complete=False, items=len(items), in_stock=0)
        return stats
    stats["最後まで読めた"] = 1

    with session_scope() as db:
        pks = {
            card_id: pk
            for pk, card_id in db.execute(
                select(Card.id, Card.card_id).where(Card.card_id.is_not(None))
            )
        }
        rows = []
        in_stock = 0
        for item in items:
            pk = pks.get(item.card_id)
            if pk is None:
                stats["カード不明"] += 1
                continue
            # 在庫0でも行は作る（画面に「在庫なし」を出すため）。
            # 一覧そのものに無いカードはこのループに来ないので、こことは区別される
            if item.stock is not None and item.stock <= 0:
                stats["在庫なし"] += 1
            else:
                in_stock += 1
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
        _log_fetch(db, today, complete=True, items=len(items), in_stock=in_stock)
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
