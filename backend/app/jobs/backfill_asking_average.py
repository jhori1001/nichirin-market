"""過去の日付に「販売中の平均」を埋める。

    python -m app.jobs.backfill_asking_average            # 埋めて保存
    python -m app.jobs.backfill_asking_average --dry-run  # 数えるだけ

0015 で列を足した日より前の行は空のままなので、グラフの線が今日からしか
引けない。保存済みの出品から、その日に販売中だった出品を拾って埋める。

作り物の相場を作らないために、次の2つを守る。
  - 行を新しく作らない。すでに daily_prices にある日付（毎日の追跡が
    実際に動いた日）の、この1列だけを上書きする。
  - 「その日に販売中だった」は、最初に見つけた日から最後に見かけた日の
    間にその日が入る出品だけ。後から見つけた出品を過去に混ぜない（0014）。

ネットワークには一切つながない。
"""

from __future__ import annotations

import argparse
import datetime as dt
import logging

from sqlalchemy import func, select, update

from app.db import session_scope
from app.models import Card, DailyPrice, SaleSource
from app.services import daily_pricing, pricing, settings_store

logger = logging.getLogger(__name__)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--dry-run", action="store_true", help="保存せずに数えるだけ")
    parser.add_argument(
        "--card-id", default=None, help="このカードだけ埋める（例 A01-002）。省略で全カード"
    )
    # 番号の無いプロモは名前で指定する（2026-11-11、冨岡義勇のプロモを2種類に
    # 分けたとき、混ざっていた日の「販売中」を直すために足した）
    parser.add_argument("--name", default=None, help="このカードだけ（cards.name そのまま）")
    parser.add_argument("--since", default=None, help="この日付以降の行だけ（例 2026-11-09）")
    parser.add_argument("--until", default=None, help="この日付までの行だけ（例 2026-11-10）")
    # 埋め直すのではなく、その日の「販売中」を空にする。別のカードの出品が
    # 混ざって書かれた日など、正しい値を後から作れない日に使う（グラフは
    # 前後の点をつなぐので、落ち込みだけが消える）。1枚に絞ったときだけ使える
    parser.add_argument("--clear", action="store_true", help="販売中の平均・件数・最安を空にする")
    args = parser.parse_args()

    logging.basicConfig(
        level=logging.INFO, format="%(asctime)s %(levelname)-5s [%(name)s] %(message)s"
    )

    source = SaleSource.YAHOO_FLEA
    with session_scope() as db:
        config = pricing.PricingConfig.from_settings(
            lambda key, default: settings_store.get_setting(db, key, default)
        )
        cards = {c.id: c for c in db.scalars(select(Card)).all()}

        target_pk = None
        if args.card_id:
            target = db.scalar(select(Card).where(Card.card_id == args.card_id))
            if target is None:
                logger.error("カードが見つかりません: %s", args.card_id)
                return
            target_pk = target.id
        elif args.name:
            target = db.scalar(select(Card).where(Card.name == args.name))
            if target is None:
                logger.error("カードが見つかりません: %s", args.name)
                return
            target_pk = target.id

        # 埋める対象は「すでにある行」だけ。日付を作り出さない
        stmt = (
            select(DailyPrice.id, DailyPrice.card_pk, DailyPrice.date, DailyPrice.condition_grade)
            .where(DailyPrice.source == source)
            .order_by(DailyPrice.date, DailyPrice.card_pk)
        )
        if target_pk is not None:
            stmt = stmt.where(DailyPrice.card_pk == target_pk)
        if args.since:
            stmt = stmt.where(DailyPrice.date >= dt.date.fromisoformat(args.since))
        if args.until:
            stmt = stmt.where(DailyPrice.date <= dt.date.fromisoformat(args.until))
        if args.clear and target_pk is None:
            logger.error("--clear は --card-id か --name で1枚に絞ったときだけ使えます")
            return
        rows = db.execute(stmt).all()

        filled = 0
        empty = 0
        per_day: dict[str, int] = {}
        for row in rows:
            if row.card_pk not in cards:
                continue
            if args.clear:
                logger.info("  %s %-7s 販売中を空にする", row.date, row.condition_grade)
                if not args.dry_run:
                    db.execute(
                        update(DailyPrice)
                        .where(DailyPrice.id == row.id)
                        .values(
                            average_asking_price=None,
                            lowest_asking_price=None,
                            asking_count=0,
                            updated_at=func.now(),
                        )
                    )
                continue
            # 1枚に絞ったときは、毎日の計算と同じ「出品から30日以内」に揃える
            # （直した日と直していない日で、数え方が食い違わないように）
            prices = daily_pricing.asking_prices_on(
                db, row.card_pk, source, row.condition_grade, row.date,
                fresh_only=target_pk is not None,
            )
            value = daily_pricing.asking_average(prices, config)
            if value is None:
                empty += 1
            else:
                filled += 1
                if row.condition_grade == "all":
                    key = row.date.isoformat()
                    per_day[key] = per_day.get(key, 0) + 1

            if target_pk is not None:
                logger.info(
                    "  %s %-7s 販売中の平均 %s（%d件, 最安 %s）",
                    row.date, row.condition_grade, value, len(prices),
                    min(prices) if prices else None,
                )

            if not args.dry_run:
                values = {"average_asking_price": value, "updated_at": func.now()}
                # 1枚に絞ったときは、件数と最安も同じ出品から入れ直す
                # （出品の持ち主のカードを付け替えたあとなど、3つとも古い値のままになるため）
                if target_pk is not None:
                    values["asking_count"] = len(prices)
                    values["lowest_asking_price"] = min(prices) if prices else None
                db.execute(
                    update(DailyPrice)
                    .where(DailyPrice.id == row.id)
                    # 画面側は updated_at の最大値を「データの版」として見ている。
                    # 明示して更新し、入れ直した直後から新しい数字が出るようにする
                    .values(**values)
                )

        logger.info("対象 %d行 / 平均あり %d行 / 件数不足で空 %d行", len(rows), filled, empty)
        for day, count in sorted(per_day.items()):
            logger.info("  %s: 販売中の平均が出たカード %d枚", day, count)

        if args.dry_run:
            db.rollback()
            logger.info("--dry-run なので保存しませんでした")


if __name__ == "__main__":
    main()
