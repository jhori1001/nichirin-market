"""番号の無いプロモカードを Yahoo!フリマで巡回する。

通常の track_yahoo_flea.py はカード番号（card_id）を前提にした判定
（matching.evaluate）を使う。番号が印字されていないプロモカードには
これが使えないため、別の判定（matching.evaluate_promo、タイトルに
「プロモ」「PR」の自己申告があるかだけを見る）を使う別のジョブにした
（2026-10-11、冨岡義勇・竈門禰豆子のプロモ追加にあわせて新設）。

対象カードは cards.card_id IS NULL かつ rarity='PR' のものだけなので、
通常の track_yahoo_flea.py の対象（card_id がある）とは重ならない。

新しい判定ルールなので、既存のrejudgeと同じく先に dry-run で件数を見る。

    python -m app.jobs.track_yahoo_flea_promo --dry-run   # 何件採用されるか数えるだけ
    python -m app.jobs.track_yahoo_flea_promo              # 保存・相場計算まで行う

--no-compute は、毎晩の日次更新（daily-update.yml）の中から呼ぶためのもの。
相場計算は日次更新の最後で他のカードぶんとまとめて1回だけ行うので、
ここでは出品の巡回・保存だけ行う（track_yahoo_flea.py --no-compute と同じ考え方。
2026-10-19、冨岡義勇プロモを毎晩の自動更新に組み込むにあたって追加）。
"""

from __future__ import annotations

import argparse
import logging

from app.collectors.yahoo_flea import YahooFleaCollector
from app.db import session_scope
from app.jobs.runner import batch_run
from app.models import LogStatus, SaleSource
from app.services import daily_pricing, listing_tracker

logger = logging.getLogger(__name__)

JOB_NAME = "track_yahoo_flea_promo"


def run(*, dry_run: bool = False, compute: bool = True) -> dict:
    stats: dict = {
        "cards_processed": 0,
        "listings_found": 0,
        "adopted": 0,
        "excluded": 0,
        "cards_with_price": 0,
        "cards_without_price": 0,
    }

    with batch_run(JOB_NAME) as ctx:
        with YahooFleaCollector() as collector:
            with session_scope() as db:
                scanned = listing_tracker.scan_all_promo(db, collector, dry_run=dry_run)
                if dry_run:
                    db.rollback()

            stats["cards_processed"] = scanned.cards_processed
            stats["listings_found"] = scanned.listings_found
            stats["adopted"] = scanned.adopted
            stats["excluded"] = scanned.excluded

            ctx.log(
                f"{JOB_NAME}.scan",
                LogStatus.SUCCESS,
                fetched_count=scanned.listings_found,
                adopted_count=scanned.adopted,
                excluded_count=scanned.excluded,
                message=(
                    f"cards={scanned.cards_processed} adopted={scanned.adopted} "
                    f"excluded={scanned.excluded}"
                    + ("（dry-run、保存していません）" if dry_run else "")
                ),
            )

        if not dry_run and compute:
            with session_scope() as db:
                computed = daily_pricing.compute_all(db, source_code=SaleSource.YAHOO_FLEA)
            stats["cards_with_price"] = computed.with_price
            stats["cards_without_price"] = computed.without_price

    return stats


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dry-run", action="store_true", help="保存せず、件数だけ確認する")
    parser.add_argument(
        "--no-compute", action="store_true", help="相場の計算をしない（巡回・保存だけ）"
    )
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)-5s %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)

    stats = run(dry_run=args.dry_run, compute=not args.no_compute)
    print()
    for key, value in stats.items():
        print(f"{key:<20}: {value}")


if __name__ == "__main__":
    main()
