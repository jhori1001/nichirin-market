"""FastAPI エントリポイント。"""

from __future__ import annotations

import logging
from pathlib import Path

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text

from app.api import admin, cards
from app.config import settings
from app.db import engine
from app.services import thumbnails

logging.basicConfig(
    level=settings.log_level,
    format="%(asctime)s %(levelname)-5s [%(name)s] %(message)s",
)

app = FastAPI(
    title="日輪バトルスラッシュ カード相場API",
    version="0.1.0",
    description=(
        "鬼滅の刃 日輪バトルスラッシュのカード相場を扱うAPI。"
        "Phase 1 ではKONAMI公式カードマスタのみ稼働。"
    ),
)

# ローカル開発用。一般公開時はオリジンを絞る。
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://127.0.0.1:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(cards.router)
app.include_router(admin.router)

# カード画像を /storage/cards/xxx_front.webp で配信する
storage_path = Path(settings.storage_dir)
storage_path.mkdir(parents=True, exist_ok=True)
app.mount("/storage", StaticFiles(directory=str(storage_path)), name="storage")


@app.get("/api/images/{image_key}", tags=["meta"])
def card_image(
    image_key: str,
    side: str = Query("front", pattern="^(front|back)$"),
    w: int = Query(400, ge=100, le=600),
):
    """カード画像のサムネイル。初回アクセス時に生成してディスクにキャッシュする。

    一覧で60枚並べても軽いよう、既定は幅400pxのwebp（1枚30KB程度）。
    """
    path = thumbnails.get_or_create(image_key, side=side, width=w)
    if path is None:
        raise HTTPException(status_code=404, detail="画像が見つかりません")
    return FileResponse(
        path,
        media_type="image/webp",
        headers={"Cache-Control": "public, max-age=86400"},
    )


@app.get("/api/health", tags=["meta"])
def health() -> dict[str, str]:
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        db_status = "ok"
    except Exception as exc:  # noqa: BLE001
        db_status = f"error: {type(exc).__name__}"
    return {"status": "ok", "database": db_status}
