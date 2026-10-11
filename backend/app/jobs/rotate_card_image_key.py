"""カードのkonami_image_keyを作り直し、画像配信URLを変える。

画像配信（/img/cards/[key]/[file]）はkonami_image_key単位でVercelのCDNに
最大30日キャッシュされる（Cache-Control: s-maxage=2592000）。中身だけを
直した（swap_card_images.pyなど）場合、以前そのURLを見たブラウザ・CDNの
キャッシュには古い画像が残り得る。URL自体を変えてしまえば、古いキャッシュを
踏むことがなくなる（2026-10-11、義勇・禰豆子の画像入れ替え修正にあわせて）。

card_idがあるカードはcard_idを、無ければname+rarityを種にしてmd5を作り直す
（add_promo_card.py / add_promo_card_image.py と同じ作り方）。同じ種では
前回と同じ値になってしまうため、作り直すたびに変わる値（現在時刻）を混ぜる。

    python -m app.jobs.rotate_card_image_key --name "冨岡義勇（プロモ）"
    python -m app.jobs.rotate_card_image_key --name "冨岡義勇（プロモ）" --apply
"""

from __future__ import annotations

import argparse
import hashlib
import logging
import time

from sqlalchemy import select

from app.config import settings
from app.db import session_scope
from app.models import Card

logger = logging.getLogger(__name__)


def run(db, *, card_id: str | None, name: str | None, rarity: str | None, apply: bool) -> None:
    if card_id:
        card = db.scalar(select(Card).where(Card.card_id == card_id))
        label = f"card_id={card_id}"
    else:
        stmt = select(Card).where(Card.name == name)
        if rarity:
            stmt = stmt.where(Card.rarity == rarity)
        card = db.scalar(stmt)
        label = f"name={name} rarity={rarity}"

    if card is None:
        logger.error("見つかりません: %s", label)
        return

    new_key = hashlib.md5(f"{card.konami_image_key}:{time.time_ns()}".encode()).hexdigest()
    logger.info("%s: %s -> %s", label, card.konami_image_key, new_key)
    if apply:
        card.konami_image_key = new_key
        db.flush()
        logger.info("反映しました")
    else:
        logger.info("（確認だけ。--apply を付けると実際に反映する）")


def main() -> None:
    parser = argparse.ArgumentParser(description="konami_image_keyを作り直し、画像配信URLを変える")
    parser.add_argument("--card-id", default=None)
    parser.add_argument("--name", default=None)
    parser.add_argument("--rarity", default=None)
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()

    if not args.card_id and not args.name:
        parser.error("--card-id か --name のどちらかを指定してください")

    logging.basicConfig(
        level=settings.log_level, format="%(asctime)s %(levelname)-5s [%(name)s] %(message)s"
    )
    with session_scope() as db:
        run(db, card_id=args.card_id, name=args.name, rarity=args.rarity, apply=args.apply)
        if not args.apply:
            db.rollback()


if __name__ == "__main__":
    main()
