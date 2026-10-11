"""プロモカードの画像を、チェックアウト内のローカルファイルから card_images に入れる。

プロモカードの画像はKONAMI公式のURLが無いため、store_card_images.py の
URL取得は使えない。その代わりにこのジョブは、リポジトリに一時的にコミットした
画像ファイル（backend/tmp_promo_images/、CLAUDE.mdのルール4の例外として
2026-10-11にユーザー了承のうえ一時的に置いたもの）を読んで、同じ変換
（_variants）・同じ保存（_upsert）で card_images に入れる。

反映を確認したら、tmp_promo_images/ のファイルはリポジトリから削除する
（DBに入った後は、作業木には残さない）。

    python -m app.jobs.add_promo_card_image --card-id P01-001 \\
        --front tmp_promo_images/P01-001_front.jpg               # 確認だけ

    python -m app.jobs.add_promo_card_image ... --apply           # 実際に反映
"""

from __future__ import annotations

import argparse
import hashlib
import logging
import re
from pathlib import Path

from sqlalchemy import select

from app.config import settings
from app.db import session_scope
from app.jobs.store_card_images import _upsert, _variants
from app.models import Card

logger = logging.getLogger(__name__)

_HEX32_RE = re.compile(r"^[0-9a-f]{32}$")


def run(db, *, card_id: str, front: Path | None, back: Path | None, apply: bool) -> None:
    card = db.scalar(select(Card).where(Card.card_id == card_id))
    if card is None:
        logger.error("見つかりません: card_id=%s", card_id)
        return

    # /img/cards/[key]/[file] は key を32桁16進数限定で検証している。
    # add_promo_card.py の古い実行で "promo:<card_id>" のような形で入れていた
    # 場合はここで直す（新しいadd_promo_card.pyはmd5で最初から32桁16進数にする）。
    if not _HEX32_RE.match(card.konami_image_key):
        new_key = hashlib.md5(f"promo:{card_id}".encode()).hexdigest()
        logger.info(
            "konami_image_keyを画像配信に使える形へ修正: %s -> %s",
            card.konami_image_key,
            new_key,
        )
        if apply:
            card.konami_image_key = new_key

    for side, path in (("front", front), ("back", back)):
        if path is None:
            continue
        raw = path.read_bytes()
        variants = _variants(raw)
        logger.info(
            "%s %s: large=%sx%s(%dバイト) thumb=%sx%s(%dバイト)",
            card_id,
            side,
            variants["large"][1],
            variants["large"][2],
            len(variants["large"][0]),
            variants["thumb"][1],
            variants["thumb"][2],
            len(variants["thumb"][0]),
        )
        if apply:
            for variant_name, blob in variants.items():
                _upsert(db, card, side, variant_name, blob, url=f"local:{path.name}", last_modified=None)

    if apply:
        db.flush()
        logger.info("反映しました: card_id=%s", card_id)
    else:
        logger.info("（確認だけ。--apply を付けると実際に反映する）")


def main() -> None:
    parser = argparse.ArgumentParser(description="プロモカードの画像をローカルファイルから登録する")
    parser.add_argument("--card-id", required=True)
    parser.add_argument("--front", type=Path, default=None, help="表面の画像ファイル")
    parser.add_argument("--back", type=Path, default=None, help="裏面の画像ファイル")
    parser.add_argument("--apply", action="store_true", help="実際に反映する")
    args = parser.parse_args()

    if args.front is None and args.back is None:
        parser.error("--front か --back の少なくとも一方を指定してください")

    logging.basicConfig(
        level=settings.log_level, format="%(asctime)s %(levelname)-5s [%(name)s] %(message)s"
    )
    with session_scope() as db:
        run(db, card_id=args.card_id, front=args.front, back=args.back, apply=args.apply)
        if not args.apply:
            db.rollback()


if __name__ == "__main__":
    main()
