"""カードの name を1件だけ手で直す（内部idで指定）。

同じ図柄のカードが別に存在するなど、名前だけでは見分けがつかないときに使う
（例: プロモカードと通常カードで図柄が同じで、一覧・検索で区別が付かない）。

    python -m app.jobs.update_card_name --id 121 --new-name "竈門禰豆子（プロモ）"   # 確認だけ

    python -m app.jobs.update_card_name ... --apply   # 実際に反映
"""

from __future__ import annotations

import argparse
import logging

from app.config import settings
from app.db import session_scope
from app.models import Card

logger = logging.getLogger(__name__)


def run(db, *, card_pk: int, new_name: str, apply: bool) -> None:
    card = db.get(Card, card_pk)
    if card is None:
        logger.error("見つかりません: id=%s", card_pk)
        return

    logger.info("id=%s card_id=%s 変更予定: %s -> %s", card.id, card.card_id, card.name, new_name)

    if apply:
        card.name = new_name
        logger.info("反映しました")
    else:
        logger.info("（確認だけ。--apply を付けると実際に反映する）")


def main() -> None:
    parser = argparse.ArgumentParser(description="カードのnameを1件だけ直す")
    parser.add_argument("--id", type=int, required=True, help="cards.id（内部id）")
    parser.add_argument("--new-name", required=True)
    parser.add_argument("--apply", action="store_true", help="実際に反映する")
    args = parser.parse_args()

    logging.basicConfig(
        level=settings.log_level, format="%(asctime)s %(levelname)-5s [%(name)s] %(message)s"
    )
    with session_scope() as db:
        run(db, card_pk=args.id, new_name=args.new_name, apply=args.apply)
        if not args.apply:
            db.rollback()


if __name__ == "__main__":
    main()
