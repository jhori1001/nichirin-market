"""cards.image_phash を、既に card_images にある画像から計算し直す（1回だけ流す後始末）。

    python -m app.jobs.backfill_image_phash

画像認証（弾の見分け）を入れた時点で、それ以前に保存済みだったカードには
指紋が入っていない。store_card_images.py は次に画像を取り直したときにしか
指紋を計算しないので、それを待たずにまとめて埋める。

ネットワークには一切つながない。card_images に既にある画像を読むだけ。
"""

from __future__ import annotations

import logging

from sqlalchemy import select

from app.db import session_scope
from app.models import Card, CardImage
from app.services import image_match

logger = logging.getLogger(__name__)


def main() -> None:
    logging.basicConfig(
        level=logging.INFO, format="%(asctime)s %(levelname)-5s [%(name)s] %(message)s"
    )

    filled = 0
    skipped_no_image = 0
    errors = 0

    with session_scope() as db:
        cards = db.scalars(select(Card).where(Card.image_phash.is_(None))).all()
        for card in cards:
            image = db.scalar(
                select(CardImage).where(
                    CardImage.card_pk == card.id,
                    CardImage.side == "front",
                    CardImage.variant == "large",
                )
            )
            if image is None:
                skipped_no_image += 1
                continue
            try:
                card.image_phash = image_match.compute_phash(image.data)
                filled += 1
            except Exception as exc:  # noqa: BLE001  1枚の失敗で全体を止めない
                errors += 1
                logger.warning("指紋を計算できません %s: %s", card.card_id, exc)

        db.commit()

    logger.info(
        "指紋を埋めました %d件 / 画像がまだ無い %d件 / 失敗 %d件",
        filled,
        skipped_no_image,
        errors,
    )


if __name__ == "__main__":
    main()
