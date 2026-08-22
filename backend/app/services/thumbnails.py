"""カード画像のサムネイル生成。

公式のカード画像は 600x870 で1枚 300〜450KB ある。一覧で60枚並べると
そのままでは 25MB 近くなり、特にスマホで重い。
そこで幅を指定して縮小した webp をディスクにキャッシュして配信する。

元画像は storage/cards/ に、サムネイルは storage/thumbs/ に置く。
元画像より新しいサムネイルがあればそれを返し、無ければ作る。
"""

from __future__ import annotations

import logging
from pathlib import Path

from PIL import Image

from app.config import settings

logger = logging.getLogger(__name__)

CARDS_DIR = "cards"
THUMBS_DIR = "thumbs"
ALLOWED_WIDTHS = (200, 320, 400, 600)
DEFAULT_WIDTH = 400
QUALITY = 80


def storage_root() -> Path:
    return Path(settings.storage_dir)


def source_path(image_key: str, side: str) -> Path:
    return storage_root() / CARDS_DIR / f"{image_key}_{side}.webp"


def thumb_path(image_key: str, side: str, width: int) -> Path:
    return storage_root() / THUMBS_DIR / f"{image_key}_{side}_{width}.webp"


def normalize_width(width: int | None) -> int:
    """想定外の幅でディスクを埋めないよう、決め打ちの候補に丸める。"""
    if not width:
        return DEFAULT_WIDTH
    return min(ALLOWED_WIDTHS, key=lambda w: abs(w - width))


def get_or_create(image_key: str, side: str = "front", width: int | None = None) -> Path | None:
    """サムネイルのパスを返す。元画像が無ければ None。"""
    if side not in ("front", "back"):
        return None
    src = source_path(image_key, side)
    if not src.is_file():
        return None

    w = normalize_width(width)
    dest = thumb_path(image_key, side, w)
    if dest.is_file() and dest.stat().st_mtime >= src.stat().st_mtime:
        return dest

    dest.parent.mkdir(parents=True, exist_ok=True)
    with Image.open(src) as im:
        im = im.convert("RGB")
        if im.width > w:
            height = round(im.height * w / im.width)
            im = im.resize((w, height), Image.LANCZOS)
        im.save(dest, format="WEBP", quality=QUALITY, method=6)
    logger.debug("サムネイルを作成しました: %s", dest.name)
    return dest


def generate_all(width: int | None = None) -> dict[str, int]:
    """storage/cards の全画像ぶんを事前生成する。"""
    w = normalize_width(width)
    stats = {"created": 0, "skipped": 0, "errors": 0, "width": w}
    cards_dir = storage_root() / CARDS_DIR
    if not cards_dir.is_dir():
        return stats

    for src in sorted(cards_dir.glob("*.webp")):
        stem = src.stem  # <key>_front / <key>_back
        if "_" not in stem:
            continue
        image_key, _, side = stem.rpartition("_")
        if side not in ("front", "back"):
            continue
        dest = thumb_path(image_key, side, w)
        already = dest.is_file() and dest.stat().st_mtime >= src.stat().st_mtime
        try:
            get_or_create(image_key, side, w)
        except Exception as exc:  # noqa: BLE001
            stats["errors"] += 1
            logger.warning("サムネイル生成に失敗 %s: %s", src.name, exc)
            continue
        if already:
            stats["skipped"] += 1
        else:
            stats["created"] += 1
    return stats
