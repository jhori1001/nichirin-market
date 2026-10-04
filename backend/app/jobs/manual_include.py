"""manual_exclude.py で手で除外した出品を、取り消して採用に戻す。

A01-002（竈門炭治郎 UR パラレル）で、「候補が2件あって特定できない」という
理由で両方除外したことが2026-10-04にあった。しかしタイトルに番号・弾・技名が
一切無い出品の多くは、実際には単に1弾の普通の出品で、2弾の場合は商品説明に
「2弾」等が明記されているとユーザーが確認した。つまり「特定できないから両方
除外」は過剰だった。1件ずつ、確認が取れたものから戻すための道具。

manual_exclude.py が書いた raw.manual_exclude はそのまま残し（除外されていた
事実と理由の記録として）、raw.manual_exclude_reversed に戻した理由を足す。
is_adopted・exclusion_reason は、除外する前の状態（is_adopted=True,
exclusion_reason=None）に戻す。元々 exclusion_reason が "manual" 以外だった
出品には使わない想定（manual_exclude.py で除外したものだけを戻す道具）。

    python -m app.jobs.manual_include --external-id z123456789 --note "..."           # 確認だけ
    python -m app.jobs.manual_include --external-id z123456789 --note "..." --apply    # 実際に反映
"""

from __future__ import annotations

import argparse
import logging

from sqlalchemy import select

from app.config import settings
from app.db import session_scope
from app.models import SaleListing

logger = logging.getLogger(__name__)


def run(db, external_id: str, note: str, apply: bool) -> None:
    listing = db.scalar(select(SaleListing).where(SaleListing.external_id == external_id))
    if listing is None:
        logger.error("見つかりません: external_id=%s", external_id)
        return

    logger.info(
        "  %s %s円 %s点 採用=%s 除外理由=%s",
        listing.listing_status,
        listing.price,
        listing.match_score,
        listing.is_adopted,
        listing.exclusion_reason,
    )
    logger.info("  %s", listing.title)

    if listing.exclusion_reason != "manual":
        logger.error(
            "除外理由が manual ではありません（%s）。この道具は手で除外したものだけ戻します",
            listing.exclusion_reason,
        )
        return

    if apply:
        raw = dict(listing.raw or {})
        raw["manual_exclude_reversed"] = {"note": note}
        listing.raw = raw
        listing.is_adopted = True
        listing.exclusion_reason = None
    logger.info("採用に戻しました" if apply else "（確認だけ。--apply を付けると反映）")


def main() -> None:
    parser = argparse.ArgumentParser(description="手で除外した出品を採用に戻す")
    parser.add_argument("--external-id", required=True, help="Yahoo!フリマの商品ID")
    parser.add_argument("--note", required=True, help="なぜ戻すか（あとで追える説明）")
    parser.add_argument("--apply", action="store_true", help="実際に反映する")
    args = parser.parse_args()

    logging.basicConfig(
        level=settings.log_level, format="%(asctime)s %(levelname)-5s [%(name)s] %(message)s"
    )
    with session_scope() as db:
        run(db, args.external_id, args.note, args.apply)
        if not args.apply:
            db.rollback()


if __name__ == "__main__":
    main()
