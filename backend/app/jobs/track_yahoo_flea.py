"""Yahoo!フリマの出品追跡バッチ（Phase 2改）。

  # 通常運用（毎日これを流す）
  python -m app.jobs.track_yahoo_flea

  # 販売中の記録だけ
  python -m app.jobs.track_yahoo_flea --scan-only

  # 消えた出品の確認だけ
  python -m app.jobs.track_yahoo_flea --resolve-only

  # 特定カードだけ
  python -m app.jobs.track_yahoo_flea --card A01-001

  # SR・UR だけ巡回する（R・Cは店の参考価格に任せ、巡回時間を減らす）
  python -m app.jobs.track_yahoo_flea --high-rarity-only

処理の流れ:
  1. カードごとに Yahoo!フリマ を検索し、販売中の出品を記録する（/search 許可パス）
  2. 前回見えていたのに消えた出品を、個別ページで確認する（/item 許可パス）
  3. 売れていれば sold として成約価格を確定させる
  4. 成約データから日次相場を計算する

robots.txt で禁止されている「売却済み検索」は使いません（設計書 5.2 / R-1）。
"""

from __future__ import annotations

import argparse
import datetime as dt
import logging

from app.collectors.yahoo_flea import YahooFleaCollector
from app.config import settings
from app.db import session_scope
from app.jobs.runner import batch_run
from app.models import LogStatus, SaleSource
from app.services import daily_pricing, listing_tracker

logger = logging.getLogger(__name__)

JOB_NAME = "track_yahoo_flea"


def run(
    *,
    card_ids: list[str] | None = None,
    scan: bool = True,
    resolve: bool = True,
    compute: bool = True,
    max_pages: int | None = None,
    batch_size: int | None = None,
    target_date: dt.date | None = None,
    high_rarity_only: bool = False,
) -> dict:
    stats: dict = {
        "source": SaleSource.YAHOO_FLEA,
        "cards_processed": 0,
        "listings_found": 0,
        "inserted": 0,
        "updated": 0,
        "adopted": 0,
        "excluded": 0,
        "checked": 0,
        "sold": 0,
        "withdrawn": 0,
        "still_open": 0,
        "resolve_errors": 0,
        "cards_with_price": 0,
        "cards_without_price": 0,
        "requests": 0,
    }

    with batch_run(JOB_NAME) as ctx:
        with YahooFleaCollector() as collector:
            # ---------------- 1. 販売中の記録 ----------------
            if scan:
                with session_scope() as db:
                    scanned = listing_tracker.scan_all(
                        db,
                        collector,
                        card_ids=card_ids,
                        max_pages=max_pages,
                        high_rarity_only=high_rarity_only,
                    )
                stats["cards_processed"] = scanned.cards_processed
                stats["listings_found"] = scanned.listings_found
                stats["inserted"] = scanned.inserted
                stats["updated"] = scanned.updated
                stats["adopted"] = scanned.adopted
                stats["excluded"] = scanned.excluded

                ctx.log(
                    f"{JOB_NAME}.scan",
                    LogStatus.SUCCESS,
                    fetched_count=scanned.listings_found,
                    adopted_count=scanned.adopted,
                    excluded_count=scanned.excluded,
                    message=(
                        f"cards={scanned.cards_processed} new={scanned.inserted} "
                        f"update={scanned.updated} hit0={len(scanned.cards_without_hits)}"
                    ),
                )

            # ---------------- 2. 消えた出品の確認 ----------------
            if resolve:
                with session_scope() as db:
                    resolved = listing_tracker.resolve_stale(
                        db, collector, batch_size=batch_size
                    )
                stats["checked"] = resolved.checked
                stats["sold"] = resolved.sold
                stats["withdrawn"] = resolved.withdrawn
                stats["still_open"] = resolved.still_open
                stats["resolve_errors"] = resolved.errors

                if resolved.unknown_statuses:
                    logger.warning("未知のステータス: %s", resolved.unknown_statuses[:10])

                ctx.log(
                    f"{JOB_NAME}.resolve",
                    LogStatus.SUCCESS,
                    fetched_count=resolved.checked,
                    adopted_count=resolved.sold,
                    message=(
                        f"sold={resolved.sold} withdrawn={resolved.withdrawn} "
                        f"still_open={resolved.still_open} errors={resolved.errors}"
                    ),
                )

            stats["requests"] = collector.request_count

        # ---------------- 3. 相場計算 ----------------
        if compute:
            with session_scope() as db:
                computed = daily_pricing.compute_all(
                    db,
                    source_code=SaleSource.YAHOO_FLEA,
                    target_date=target_date,
                    card_ids=card_ids,
                )
            stats["cards_with_price"] = computed.with_price
            stats["cards_without_price"] = computed.without_price
            stats["target_date"] = str(computed.target_date)

            ctx.log(
                f"{JOB_NAME}.compute",
                LogStatus.SUCCESS,
                adopted_count=computed.total_samples,
                excluded_count=computed.total_excluded,
                message=f"date={computed.target_date} priced={computed.with_price}",
            )

        ctx.stats = stats

    return stats


def main() -> None:
    parser = argparse.ArgumentParser(description="Yahoo!フリマの出品を追跡して相場を計算します")
    parser.add_argument("--card", action="append", dest="cards", help="対象カードID（複数可）")
    parser.add_argument("--scan-only", action="store_true", help="販売中の記録だけ行う")
    parser.add_argument("--resolve-only", action="store_true", help="消えた出品の確認だけ行う")
    parser.add_argument("--no-compute", action="store_true", help="相場計算を行わない")
    parser.add_argument("--max-pages", type=int, help="1カードあたりの検索ページ数の上限")
    parser.add_argument("--batch-size", type=int, help="1回に確認する商品ページ数の上限")
    parser.add_argument("--date", help="相場の計算対象日 YYYY-MM-DD（既定: 今日 JST）")
    parser.add_argument(
        "--high-rarity-only",
        action="store_true",
        help="SR・UR だけを巡回する（R・Cは成約データがほぼ無いため、店の参考価格に任せる）",
    )
    args = parser.parse_args()

    logging.basicConfig(
        level=settings.log_level,
        format="%(asctime)s %(levelname)-5s [%(name)s] %(message)s",
    )
    logging.getLogger("httpx").setLevel(logging.WARNING)

    stats = run(
        card_ids=args.cards,
        scan=not args.resolve_only,
        resolve=not args.scan_only,
        compute=not args.no_compute,
        max_pages=args.max_pages,
        batch_size=args.batch_size,
        target_date=dt.date.fromisoformat(args.date) if args.date else None,
        high_rarity_only=args.high_rarity_only,
    )
    print("---- 結果 ----")
    for key, value in stats.items():
        print(f"{key:20s}: {value}")


if __name__ == "__main__":
    main()
