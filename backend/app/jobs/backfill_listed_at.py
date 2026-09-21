"""保存済みの出品に、出品日時（listed_at）を入れる。

    python -m app.jobs.backfill_listed_at            # 入れる
    python -m app.jobs.backfill_listed_at --dry-run  # 数えるだけ

0019 で listed_at を足す前に保存した出品には、出品日が入っていない。
毎晩の走査でも、検索結果に出てくる出品には入っていくが、それを待つと
古い出品が平均に混ざったまま今夜まで残る。

やること: 販売中の出品を持つカードごとに、いつもの走査と同じ検索を1回だけかけ、
結果に出てきた出品の出品日時（openTime）を、保存済みの出品に入れる。
・新しい出品は作らない。既にある行の listed_at を埋めるだけ
・すでに入っている値は書き換えない
・検索は1カード1ページだけ（走査より軽い）。間隔は走査と同じ

売れた・取り下げの出品は、検索結果から消えていることが多く、日付は入らない。
それでよい（古さで外すのは販売中の出品だけ）。
"""

from __future__ import annotations

import argparse
import logging

from sqlalchemy import select, update

from app.collectors.yahoo_flea import YahooFleaCollector
from app.config import settings
from app.db import session_scope
from app.models import ListingStatus, SaleListing, SaleSource
from app.services import listing_tracker

logger = logging.getLogger(__name__)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dry-run", action="store_true", help="保存せずに数えるだけ")
    parser.add_argument("--max-pages", type=int, default=3, help="1カードあたりの検索ページ数")
    args = parser.parse_args()

    logging.basicConfig(
        level=settings.log_level, format="%(asctime)s %(levelname)-5s [%(name)s] %(message)s"
    )
    logging.getLogger("httpx").setLevel(logging.WARNING)

    collector = YahooFleaCollector()
    filled = missing_after = 0
    try:
        with session_scope() as db:
            cards = listing_tracker.trackable_cards(db)
            for card in cards:
                # 出品日が無い、販売中の出品があるカードだけ検索する
                pending = {
                    row.external_id: row.id
                    for row in db.execute(
                        select(SaleListing.id, SaleListing.external_id).where(
                            SaleListing.card_pk == card.id,
                            SaleListing.source == SaleSource.YAHOO_FLEA,
                            SaleListing.listing_status == ListingStatus.OPEN,
                            SaleListing.listed_at.is_(None),
                        )
                    )
                }
                if not pending:
                    continue

                try:
                    found = collector.search_all(
                        listing_tracker.search_keyword_for(card), max_pages=args.max_pages
                    )
                except Exception as exc:  # noqa: BLE001  1枚の失敗で止めない
                    logger.warning("検索に失敗 %s: %s", card.card_id, exc)
                    continue

                got = 0
                for item in found:
                    row_id = pending.get(item.item_id)
                    if row_id is None or item.open_date is None:
                        continue
                    got += 1
                    if not args.dry_run:
                        db.execute(
                            update(SaleListing)
                            .where(SaleListing.id == row_id, SaleListing.listed_at.is_(None))
                            .values(listed_at=item.open_date)
                        )
                filled += got
                missing_after += len(pending) - got
                logger.info(
                    "%s: 出品日を入れた %d件 / 検索に出てこなかった %d件",
                    card.card_id,
                    got,
                    len(pending) - got,
                )
                db.commit()
            if args.dry_run:
                db.rollback()
    finally:
        collector.close()

    logger.info("合計: 出品日を入れた %d件 / 入らなかった %d件%s", filled, missing_after,
                "（--dry-run なので保存していません）" if args.dry_run else "")


if __name__ == "__main__":
    main()
