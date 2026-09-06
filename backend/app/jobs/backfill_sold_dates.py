"""成約日の埋め直し（1回だけ流す後始末）。

  python -m app.jobs.backfill_sold_dates
  python -m app.jobs.backfill_sold_dates --limit 50     # 少しだけ試す

■ なぜ必要か
検索結果には売却済みの出品も混ざって返ってくる。それを拾うとき、実際に
売れた日は分からないので「見つけた日時」を成約日として記録していた。
そのため運用開始時にまとめて拾った過去の成約が全部同じ日付になり、
「過去30日の相場」のように期間を区切った集計ができなかった。

商品ページ /item/<id>（robots.txt で許可）から最終更新日を取り、
本物の成約日に置き換える。以降に増える分は「販売中→売却済み」の変化を
毎日の走査で観測できるため、この処理の対象にはならない。

相手サイトへの負荷を抑えるため、設定の間隔（既定3秒）を守って1件ずつ見る。
200件で約10分かかる。
"""

from __future__ import annotations

import argparse
import logging

from app.collectors.yahoo_flea import YahooFleaCollector
from app.db import session_scope
from app.jobs.runner import batch_run
from app.models import LogStatus, SaleSource
from app.services import listing_tracker

logger = logging.getLogger(__name__)

JOB_NAME = "backfill_sold_dates"


def run(*, limit: int = 400) -> dict:
    with batch_run(JOB_NAME) as ctx:
        with YahooFleaCollector() as collector:
            with session_scope() as db:
                result = listing_tracker.backfill_sold_dates(db, collector, limit=limit)
            requests = collector.request_count

        ctx.log(
            JOB_NAME,
            LogStatus.SUCCESS,
            fetched_count=result.checked,
            adopted_count=result.fixed,
            message=(
                f"fixed={result.fixed} gone={result.gone} "
                f"unresolved={result.unresolved} errors={result.errors}"
            ),
        )

    return {
        "source": SaleSource.YAHOO_FLEA,
        "targets": result.targets,
        "checked": result.checked,
        "fixed": result.fixed,
        "gone": result.gone,
        "unresolved": result.unresolved,
        "errors": result.errors,
        "requests": requests,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="成約日を商品ページの更新日で埋め直す")
    parser.add_argument(
        "--limit",
        type=int,
        default=400,
        help="一度に確認する件数の上限（既定 400）",
    )
    args = parser.parse_args()

    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)-5s [%(name)s] %(message)s",
    )

    stats = run(limit=args.limit)
    for key, value in stats.items():
        print(f"{key:<20}: {value}")

    # 対象が残っていれば、もう一度流す必要があることを知らせる
    if stats["checked"] >= args.limit:
        print("\n上限まで処理しました。残りがあるので、もう一度実行してください。")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
