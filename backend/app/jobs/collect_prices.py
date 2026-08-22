"""Phase 2 バッチ: 成約価格の取り込み → 判定 → 相場計算。

  # CSVから取り込んで相場まで計算する
  docker compose exec api python -m app.jobs.collect_prices --csv data/sales_import.csv

  # 特定カードだけ
  docker compose exec api python -m app.jobs.collect_prices --csv data/sales_import.csv --card A01-001

  # 取り込み済みデータから相場だけ再計算する（しきい値を変えた後などに使う）
  docker compose exec api python -m app.jobs.collect_prices --recompute-only

メルカリの自動取得は実装していません（設計書 R-1）。
価格の入り口は PriceSource 実装を差し替えるだけで増やせます。
"""

from __future__ import annotations

import argparse
import datetime as dt
import logging

from app.collectors.price_source import ManualCsvSource
from app.config import settings
from app.db import session_scope
from app.jobs.runner import batch_run
from app.models import LogStatus
from app.services import daily_pricing, sales_ingest

logger = logging.getLogger(__name__)

JOB_NAME = "collect_prices"
DEFAULT_CSV = "data/sales_import.csv"


def run(
    *,
    csv_path: str | None = DEFAULT_CSV,
    source_code: str = "manual",
    card_ids: list[str] | None = None,
    recompute_only: bool = False,
    target_date: dt.date | None = None,
) -> dict:
    stats: dict = {
        "source": source_code,
        "cards_processed": 0,
        "fetched": 0,
        "inserted": 0,
        "updated": 0,
        "adopted": 0,
        "excluded": 0,
        "cards_with_price": 0,
        "cards_without_price": 0,
        "csv_skipped_rows": 0,
    }

    with batch_run(JOB_NAME) as ctx:
        # ---------------- 1. 取り込み + 判定 ----------------
        if not recompute_only:
            source = None
            with ctx.step(f"{JOB_NAME}.load_source", target_url=csv_path):
                source = ManualCsvSource(csv_path or DEFAULT_CSV)
                stats["csv_skipped_rows"] = len(source.skipped_rows)
                for message in source.skipped_rows[:20]:
                    logger.warning("CSVスキップ: %s", message)

            if source is None:
                ctx.stats = stats
                logger.error("価格ソースを読み込めませんでした")
                return stats

            with session_scope() as db:
                ingest = sales_ingest.ingest_all(db, source, card_ids=card_ids)

            stats["cards_processed"] = ingest.cards_processed
            stats["fetched"] = ingest.fetched
            stats["inserted"] = ingest.inserted
            stats["updated"] = ingest.updated
            stats["adopted"] = ingest.adopted
            stats["excluded"] = ingest.excluded

            ctx.log(
                f"{JOB_NAME}.ingest",
                LogStatus.SUCCESS,
                fetched_count=ingest.fetched,
                adopted_count=ingest.adopted,
                excluded_count=ingest.excluded,
                message=(
                    f"cards={ingest.cards_processed} inserted={ingest.inserted} "
                    f"updated={ingest.updated} データなしカード={len(ingest.skipped_cards)}"
                ),
            )

        # ---------------- 2. 相場計算 ----------------
        with session_scope() as db:
            computed = daily_pricing.compute_all(
                db, source_code=source_code, target_date=target_date, card_ids=card_ids
            )

        stats["cards_with_price"] = computed.with_price
        stats["cards_without_price"] = computed.without_price
        stats["target_date"] = str(computed.target_date)

        ctx.log(
            f"{JOB_NAME}.compute",
            LogStatus.SUCCESS,
            adopted_count=computed.total_samples,
            excluded_count=computed.total_excluded,
            message=(
                f"date={computed.target_date} 相場あり={computed.with_price} "
                f"相場なし={computed.without_price}"
            ),
        )

        ctx.stats = stats

    return stats


def main() -> None:
    parser = argparse.ArgumentParser(description="成約価格を取り込んで相場を計算します")
    parser.add_argument("--csv", default=DEFAULT_CSV, help=f"取り込むCSV（既定: {DEFAULT_CSV}）")
    parser.add_argument("--source", default="manual", help="ソースコード（既定: manual）")
    parser.add_argument(
        "--card",
        action="append",
        dest="cards",
        help="対象カードIDを限定する（複数指定可）例: --card A01-001",
    )
    parser.add_argument(
        "--recompute-only",
        action="store_true",
        help="CSVを読まず、取り込み済みデータから相場だけ再計算する",
    )
    parser.add_argument("--date", help="計算対象日 YYYY-MM-DD（既定: 今日 JST）")
    args = parser.parse_args()

    logging.basicConfig(
        level=settings.log_level,
        format="%(asctime)s %(levelname)-5s [%(name)s] %(message)s",
    )

    target_date = dt.date.fromisoformat(args.date) if args.date else None

    stats = run(
        csv_path=args.csv,
        source_code=args.source,
        card_ids=args.cards,
        recompute_only=args.recompute_only,
        target_date=target_date,
    )
    print("---- 結果 ----")
    for key, value in stats.items():
        print(f"{key:20s}: {value}")


if __name__ == "__main__":
    main()
