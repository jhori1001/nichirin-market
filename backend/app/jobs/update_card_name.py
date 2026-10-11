"""カードの name / search_keywords を1件だけ手で直す（内部idで指定）。

name: 同じ図柄のカードが別に存在するなど、名前だけでは見分けがつかないときに使う
（例: プロモカードと通常カードで図柄が同じで、一覧・検索で区別が付かない）。

search_keywords: Yahoo!フリマの検索語（listing_tracker.search_keyword_for）は
search_keywords が無ければ card.name から組み立てる。nameに「（プロモ）」等の
表示用の飾りを足すと、出品者が書かない語で検索することになり、実在する
出品を取りこぼす（2026-10-11、竈門禰豆子のnameに「（プロモ）」を足した
あとに発覚）。nameを飾るときは、必ずsearch_keywordsも
（飾りを除いた形で）明示的に埋めること。

    python -m app.jobs.update_card_name --id 121 --new-name "竈門禰豆子（プロモ）" \\
        --search-keywords "竈門禰豆子 日輪バトルスラッシュ PR"   # 確認だけ

    python -m app.jobs.update_card_name ... --apply   # 実際に反映
"""

from __future__ import annotations

import argparse
import logging

from app.config import settings
from app.db import session_scope
from app.models import Card

logger = logging.getLogger(__name__)


def run(
    db,
    *,
    card_pk: int,
    new_name: str | None,
    search_keywords: str | None,
    apply: bool,
) -> None:
    card = db.get(Card, card_pk)
    if card is None:
        logger.error("見つかりません: id=%s", card_pk)
        return

    if new_name is not None:
        logger.info("id=%s card_id=%s name変更予定: %s -> %s", card.id, card.card_id, card.name, new_name)
    if search_keywords is not None:
        logger.info(
            "id=%s search_keywords変更予定: %s -> %s",
            card.id,
            card.search_keywords,
            search_keywords,
        )

    if apply:
        if new_name is not None:
            card.name = new_name
        if search_keywords is not None:
            card.search_keywords = search_keywords
        logger.info("反映しました")
    else:
        logger.info("（確認だけ。--apply を付けると実際に反映する）")


def main() -> None:
    parser = argparse.ArgumentParser(description="カードのname/search_keywordsを1件だけ直す")
    parser.add_argument("--id", type=int, required=True, help="cards.id（内部id）")
    parser.add_argument("--new-name", default=None)
    parser.add_argument("--search-keywords", default=None, help="Yahoo!フリマの検索語を明示的に指定")
    parser.add_argument("--apply", action="store_true", help="実際に反映する")
    args = parser.parse_args()

    if args.new_name is None and args.search_keywords is None:
        parser.error("--new-name か --search-keywords のどちらかを指定してください")

    logging.basicConfig(
        level=settings.log_level, format="%(asctime)s %(levelname)-5s [%(name)s] %(message)s"
    )
    with session_scope() as db:
        run(
            db,
            card_pk=args.id,
            new_name=args.new_name,
            search_keywords=args.search_keywords,
            apply=args.apply,
        )
        if not args.apply:
            db.rollback()


if __name__ == "__main__":
    main()
