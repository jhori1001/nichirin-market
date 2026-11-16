"""カード画像を公式から取り、縮小して card_images に置く。

    python -m app.jobs.store_card_images            # 取って保存
    python -m app.jobs.store_card_images --force    # 変わっていなくても取り直す
    python -m app.jobs.store_card_images --missing-only  # 画像がまだ無いカードだけ（毎晩はこれ）

画面は公式の画像URLではなく、ここに置いた画像を配る（0016）。
見に来た人のブラウザが公式のサーバーを直接叩かないようにするため。

公式への負荷は最小にする。
  - 前回の Last-Modified を覚えておき、If-Modified-Since を付けて聞く。
    変わっていなければ 304 が返り、本体は送られてこない
  - リクエストの間隔は konami_image_interval_sec（既定1秒）空ける
  - 表と裏で1枚ずつ、1日1回だけ
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import io
import logging
from email.utils import parsedate_to_datetime

from PIL import Image
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from app.collectors.http import CrawlError, PoliteClient
from app.config import settings
from app.db import session_scope
from app.models import Card, CardImage

logger = logging.getLogger(__name__)

SIDES = ("front", "back")

# 一覧やタイル用。長い辺をこの大きさに収める
THUMB_LONG_EDGE = 440
THUMB_QUALITY = 80
# 詳細と拡大表示用。元の大きさのまま詰め直す
LARGE_QUALITY = 85


def _http_date(value: dt.datetime) -> str:
    return value.astimezone(dt.timezone.utc).strftime("%a, %d %b %Y %H:%M:%S GMT")


def _encode(image: Image.Image, quality: int) -> tuple[bytes, int, int]:
    buffer = io.BytesIO()
    image.save(buffer, "WEBP", quality=quality, method=6)
    return buffer.getvalue(), image.width, image.height


def _variants(raw: bytes) -> dict[str, tuple[bytes, int, int]]:
    """元画像から、置く大きさの版を作る。"""
    with Image.open(io.BytesIO(raw)) as source:
        # 透過や色の持ち方がばらばらでも WebP に詰められるようにそろえる
        base = source.convert("RGBA") if source.mode in ("P", "LA", "RGBA") else source.convert("RGB")

        large = _encode(base, LARGE_QUALITY)

        thumb_image = base.copy()
        thumb_image.thumbnail((THUMB_LONG_EDGE, THUMB_LONG_EDGE), Image.LANCZOS)
        thumb = _encode(thumb_image, THUMB_QUALITY)

    return {"large": large, "thumb": thumb}


def _upsert(db, card: Card, side: str, variant: str, blob: tuple[bytes, int, int],
            url: str, last_modified: dt.datetime | None) -> None:
    data, width, height = blob
    values = {
        "card_pk": card.id,
        "side": side,
        "variant": variant,
        "content_type": "image/webp",
        "data": data,
        "width": width,
        "height": height,
        "byte_size": len(data),
        "sha256": hashlib.sha256(data).hexdigest(),
        "source_url": url,
        "source_last_modified": last_modified,
    }
    stmt = insert(CardImage).values(**values)
    stmt = stmt.on_conflict_do_update(
        constraint="uq_card_images_card_side_variant",
        set_={k: stmt.excluded[k] for k in values if k not in {"card_pk", "side", "variant"}}
        | {"updated_at": dt.datetime.now(dt.timezone.utc)},
    )
    db.execute(stmt)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--force", action="store_true", help="変わっていなくても取り直す")
    # 毎晩は画像がまだ無いカード（新しく入ったカード）だけ見る。全カードに「変わったか」を聞くと
    # 1枚1秒ずつ空けるので毎晩7分半かかり、GitHub Actions の無料枠を食っていた（2026-11-16）。
    # 公式の画像が差し替わることはめったに無いので、全部の確認は週1回（daily-update.yml の日曜）でよい
    parser.add_argument("--missing-only", action="store_true", help="画像がまだ無いカードだけ取る")
    args = parser.parse_args()

    logging.basicConfig(
        level=logging.INFO, format="%(asctime)s %(levelname)-5s [%(name)s] %(message)s"
    )

    stats = {"stored": 0, "not_modified": 0, "no_url": 0, "errors": 0}
    client = PoliteClient(min_interval_sec=settings.konami_image_interval_sec)

    with session_scope() as db:
        cards = db.scalars(select(Card).where(Card.is_active.is_(True))).all()
        existing = {
            (row.card_pk, row.side, row.variant): row
            for row in db.execute(
                select(
                    CardImage.card_pk,
                    CardImage.side,
                    CardImage.variant,
                    CardImage.source_last_modified,
                )
            ).all()
        }

        for card in cards:
            for side in SIDES:
                url = getattr(card, f"image_{side}_url")
                if not url:
                    stats["no_url"] += 1
                    continue

                have_all = all((card.id, side, v) in existing for v in ("thumb", "large"))
                if args.missing_only and have_all:
                    stats["not_modified"] += 1
                    continue
                known = existing.get((card.id, side, "large"))
                headers: dict[str, str] = {}
                # 両方の版がそろっているときだけ「変わっていなければ送らなくてよい」と伝える
                if have_all and known and known.source_last_modified and not args.force:
                    headers["If-Modified-Since"] = _http_date(known.source_last_modified)

                try:
                    response = client.request("GET", url, headers=headers)
                except CrawlError as exc:
                    stats["errors"] += 1
                    logger.warning("画像を取れません %s %s: %s", card.card_id, side, exc)
                    continue

                if response.status_code == 304:
                    stats["not_modified"] += 1
                    continue

                last_modified: dt.datetime | None = None
                raw_lm = response.headers.get("Last-Modified")
                if raw_lm:
                    try:
                        last_modified = parsedate_to_datetime(raw_lm)
                    except (TypeError, ValueError):
                        last_modified = None

                try:
                    variants = _variants(response.content)
                except Exception as exc:  # noqa: BLE001  壊れた画像で全体を止めない
                    stats["errors"] += 1
                    logger.warning("画像を読めません %s %s: %s", card.card_id, side, exc)
                    continue

                for variant, blob in variants.items():
                    _upsert(db, card, side, variant, blob, url, last_modified)
                db.commit()
                stats["stored"] += 1
                logger.info(
                    "保存 %s %s: thumb %dKB / large %dKB",
                    card.card_id,
                    side,
                    len(variants["thumb"][0]) // 1024,
                    len(variants["large"][0]) // 1024,
                )

    logger.info(
        "保存 %d / 変わっていない %d / URLなし %d / 失敗 %d",
        stats["stored"],
        stats["not_modified"],
        stats["no_url"],
        stats["errors"],
    )


if __name__ == "__main__":
    main()
