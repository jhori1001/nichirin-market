"""保存済みの出品から、相場だけを計算し直す。

    python -m app.jobs.recompute_prices              # 今日ぶん
    python -m app.jobs.recompute_prices --days 30    # 今日から遡って30日ぶん

判定ルールや外れ値の設定を変えたあと、Yahoo!フリマを見に行かずに
相場だけを付け直すための道具。ネットワークには一切つながない。

track_yahoo_flea でも相場は計算されるが、あちらは検索から始まるので
13分ほどかかる。ルールを変えた直後に結果を見たいときはこちらを使う。
"""

from __future__ import annotations

import argparse
import datetime as dt
import logging

from app.db import session_scope
from app.models import SaleSource
from app.services import daily_pricing

logger = logging.getLogger(__name__)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--days",
        type=int,
        default=1,
        help="今日から遡って何日ぶん計算し直すか（既定 1 = 今日だけ）",
    )
    parser.add_argument(
        "--source",
        default=SaleSource.YAHOO_FLEA,
        help="対象の情報源（既定 yahoo_flea）",
    )
    args = parser.parse_args()

    logging.basicConfig(
        level=logging.INFO, format="%(asctime)s %(levelname)-5s [%(name)s] %(message)s"
    )

    today = daily_pricing.today_jst()
    # 古い日から順に計算する。前日比は前の日の行を見るため
    for offset in range(args.days - 1, -1, -1):
        target = today - dt.timedelta(days=offset)
        with session_scope() as db:
            result = daily_pricing.compute_all(
                db, source_code=args.source, target_date=target
            )
        logger.info(
            "%s: 相場あり %d枚 / 相場なし %d枚",
            result.target_date,
            result.with_price,
            result.without_price,
        )


if __name__ == "__main__":
    main()
