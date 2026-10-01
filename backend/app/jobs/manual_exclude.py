"""文字のルールでは直しようがない、個別の出品を手で除外する。

写真を見て初めて分かる取り違えが実際にある（例: A01-002として拾った
出品だが、商品写真には「ヒノカミ神楽 碧羅の天」と写っていて実物は
2弾だった。タイトルには番号も弾も技名も一切無く、文字のルールでは
一生見分けられない。2026-10-01、ユーザーが写真で確認）。

そういう1件だけの例外を、rejudge_listings が毎晩ひっくり返さない形で
記録しておくための道具。raw に manual_exclude を書き込む
（resolve_by_image.py の image_match と同じやり方）。

    python -m app.jobs.manual_exclude --external-id z123456789 --note "..."           # 確認だけ
    python -m app.jobs.manual_exclude --external-id z123456789 --note "..." --apply    # 実際に反映

取り消したくなったら、DBで該当行の raw から manual_exclude キーを消し、
is_adopted・exclusion_reason を戻す（頻発するようなら戻す道具を足す）。
"""

from __future__ import annotations

import argparse
import logging

from sqlalchemy import select

from app.config import settings
from app.db import session_scope
from app.models import SaleListing

logger = logging.getLogger(__name__)

REASON = "manual"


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

    if apply:
        raw = dict(listing.raw or {})
        raw["manual_exclude"] = {"note": note}
        listing.raw = raw
        listing.is_adopted = False
        listing.exclusion_reason = REASON
    logger.info("手で除外しました" if apply else "（確認だけ。--apply を付けると反映）")


def main() -> None:
    parser = argparse.ArgumentParser(description="個別の出品を手で除外する")
    parser.add_argument("--external-id", required=True, help="Yahoo!フリマの商品ID")
    parser.add_argument("--note", required=True, help="なぜ除外するか（あとで追える説明）")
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
