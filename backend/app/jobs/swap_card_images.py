"""2枚のカードの間で画像データが入れ替わっているのを直す。

冨岡義勇・竈門禰豆子のプロモ画像を add_promo_card_image.py で別々に登録した際、
渡すURLを取り違えて互いの画像が入れ替わって登録された（2026-10-11、ユーザー
指摘「義勇と，禰豆子の画像逆だ」）。

card_images は (card_pk, side, variant) の組で一意なので、card_pk を
直接入れ替えると一時的に一意制約に抵触する。そのためデータの中身
（画像バイト列・サイズ・ハッシュなど）だけを side・variant ごとに
入れ替える。カード側（cards.image_front_url / image_back_url）に
入っている取得元URLの文字列も、同じ理由で入れ替える。

    python -m app.jobs.swap_card_images --name-a "冨岡義勇" --name-b "竈門禰豆子"
    python -m app.jobs.swap_card_images --name-a "冨岡義勇" --name-b "竈門禰豆子" --apply
"""

from __future__ import annotations

import argparse
import logging

from sqlalchemy import select

from app.config import settings
from app.db import session_scope
from app.models import Card, CardImage

logger = logging.getLogger(__name__)

_IMAGE_FIELDS = (
    "content_type",
    "data",
    "width",
    "height",
    "byte_size",
    "sha256",
    "source_url",
    "source_last_modified",
)


def _find_card(db, name: str, rarity: str | None) -> Card | None:
    stmt = select(Card).where(Card.name == name)
    if rarity:
        stmt = stmt.where(Card.rarity == rarity)
    return db.scalar(stmt)


def run(db, *, name_a: str, name_b: str, rarity: str | None, apply: bool) -> None:
    card_a = _find_card(db, name_a, rarity)
    card_b = _find_card(db, name_b, rarity)
    if card_a is None:
        logger.error("見つかりません: name=%s", name_a)
        return
    if card_b is None:
        logger.error("見つかりません: name=%s", name_b)
        return
    if card_a.id == card_b.id:
        logger.error("同じカードです: %s", name_a)
        return

    images_a = {
        (img.side, img.variant): img
        for img in db.scalars(select(CardImage).where(CardImage.card_pk == card_a.id))
    }
    images_b = {
        (img.side, img.variant): img
        for img in db.scalars(select(CardImage).where(CardImage.card_pk == card_b.id))
    }

    keys = sorted(set(images_a) | set(images_b))
    if not keys:
        logger.warning("どちらにも画像がありません")
        return

    for side, variant in keys:
        img_a = images_a.get((side, variant))
        img_b = images_b.get((side, variant))
        if img_a is None or img_b is None:
            logger.warning(
                "%s-%s: 片方にしか画像がなく入れ替えられません（a=%s b=%s）",
                side,
                variant,
                "あり" if img_a else "なし",
                "あり" if img_b else "なし",
            )
            continue

        before_a = (img_a.byte_size, img_a.sha256[:12])
        before_b = (img_b.byte_size, img_b.sha256[:12])

        saved = {field: getattr(img_a, field) for field in _IMAGE_FIELDS}
        if apply:
            for field in _IMAGE_FIELDS:
                setattr(img_a, field, getattr(img_b, field))
                setattr(img_b, field, saved[field])

        logger.info(
            "%s-%s: a(%sバイト sha256=%s...) <-> b(%sバイト sha256=%s...)",
            side,
            variant,
            before_a[0],
            before_a[1],
            before_b[0],
            before_b[1],
        )

    for side in ("front", "back"):
        field = f"image_{side}_url"
        url_a = getattr(card_a, field)
        url_b = getattr(card_b, field)
        if url_a is None and url_b is None:
            continue
        logger.info("%s: a=%s <-> b=%s", field, url_a, url_b)
        if apply:
            setattr(card_a, field, url_b)
            setattr(card_b, field, url_a)

    if apply:
        db.flush()
        logger.info("反映しました: %s <-> %s", name_a, name_b)
    else:
        logger.info("（確認だけ。--apply を付けると実際に反映する）")


def main() -> None:
    parser = argparse.ArgumentParser(description="2枚のカードの間で入れ替わった画像データを直す")
    parser.add_argument("--name-a", required=True)
    parser.add_argument("--name-b", required=True)
    parser.add_argument("--rarity", default=None, help="同名カードが複数あるときの絞り込み")
    parser.add_argument("--apply", action="store_true", help="実際に反映する")
    args = parser.parse_args()

    logging.basicConfig(
        level=settings.log_level, format="%(asctime)s %(levelname)-5s [%(name)s] %(message)s"
    )
    with session_scope() as db:
        run(db, name_a=args.name_a, name_b=args.name_b, rarity=args.rarity, apply=args.apply)
        if not args.apply:
            db.rollback()


if __name__ == "__main__":
    main()
