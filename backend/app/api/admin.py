"""管理用 API（要件19）。

初期版は自分専用なので認証は付けていない。
一般公開する際は main.py で本ルータに認証依存を挟むだけで塞げるようにしてある。
"""

from __future__ import annotations

import datetime as dt
import shutil
from pathlib import Path
from typing import Any

from fastapi import APIRouter, BackgroundTasks, Depends, File, HTTPException, Query, UploadFile
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.collectors.price_source import ManualCsvSource
from app.config import settings as app_settings
from app.db import get_db
from app.models import Batch, Card, CrawlLog
from app.schemas import (
    BatchOut,
    ComputePricesRequest,
    ComputePricesResponse,
    CrawlLogOut,
    ImportSalesResponse,
    MasterStatus,
    RecrawlRequest,
    SettingIn,
)
from app.services import card_master, daily_pricing, sales_ingest, settings_store

router = APIRouter(prefix="/api/admin", tags=["admin"])


@router.get("/batches", response_model=list[BatchOut])
def list_batches(db: Session = Depends(get_db), limit: int = Query(30, ge=1, le=200)):
    return (
        db.execute(select(Batch).order_by(Batch.started_at.desc()).limit(limit)).scalars().all()
    )


@router.get("/logs", response_model=list[CrawlLogOut])
def list_logs(
    db: Session = Depends(get_db),
    batch_id: str | None = None,
    status: str | None = None,
    limit: int = Query(200, ge=1, le=1000),
):
    stmt = select(CrawlLog).order_by(CrawlLog.started_at.desc()).limit(limit)
    if batch_id:
        stmt = stmt.where(CrawlLog.batch_id == batch_id)
    if status:
        stmt = stmt.where(CrawlLog.status == status)
    return db.execute(stmt).scalars().all()


@router.get("/master/status", response_model=MasterStatus)
def master_status(db: Session = Depends(get_db), limit: int = Query(100, ge=1, le=500)):
    """card_id / name が未入力のカードを返す（Phase 1.5 の進捗確認用）。"""
    from app.api.cards import _to_summary  # 循環importを避けるため関数内import

    complete, total = card_master.master_completion(db)
    incomplete = (
        db.execute(
            select(Card)
            .where((Card.card_id.is_(None)) | (Card.name.is_(None)))
            .order_by(Card.card_type, Card.rarity, Card.konami_image_key)
            .limit(limit)
        )
        .scalars()
        .all()
    )
    return MasterStatus(
        complete=complete,
        total=total,
        incomplete_cards=[_to_summary(c, None, None) for c in incomplete],
    )


@router.post("/master/export")
def export_master(db: Session = Depends(get_db), path: str = "data/card_master_seed.csv"):
    count = card_master.export_template(db, path)
    db.commit()
    return {"exported_rows": count, "path": path}


@router.post("/master/import")
def import_master(db: Session = Depends(get_db), path: str = "data/card_master_seed.csv"):
    try:
        result = card_master.import_csv(db, path)
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail=f"CSVが見つかりません: {path}") from None
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from None
    db.commit()
    complete, total = card_master.master_completion(db)
    return {
        "total_rows": result.total_rows,
        "updated": result.updated,
        "skipped_no_change": result.skipped_no_change,
        "not_found": result.not_found,
        "errors": result.errors,
        "master_completion": f"{complete}/{total}",
    }


@router.get("/settings")
def get_settings(db: Session = Depends(get_db)) -> dict[str, Any]:
    return settings_store.get_all_settings(db)


@router.post("/settings")
def update_setting(payload: SettingIn, db: Session = Depends(get_db)) -> dict[str, Any]:
    settings_store.set_setting(db, payload.key, payload.value, payload.description)
    db.commit()
    return {"key": payload.key, "value": settings_store.get_setting(db, payload.key)}


@router.post("/recrawl")
def recrawl(payload: RecrawlRequest, background: BackgroundTasks) -> dict[str, Any]:
    """再取得を非同期で走らせる（要件19「このカードだけ再取得」）。

    konami: 公式カードマスタの再取得
    prices: 取り込み済みの成約データから相場を再計算（しきい値変更後などに使う）
    """
    supported = {"konami", "prices"}
    unknown = [t for t in payload.targets if t not in supported]
    if unknown:
        raise HTTPException(
            status_code=400,
            detail=f"対応しているのは {sorted(supported)} です（未対応: {unknown}）",
        )

    if "konami" in payload.targets:
        from app.jobs.crawl_konami import run as run_konami

        background.add_task(run_konami, skip_images=payload.skip_images)

    if "prices" in payload.targets:
        from app.jobs.collect_prices import run as run_prices

        background.add_task(run_prices, recompute_only=True, card_ids=payload.card_ids)

    return {"accepted": True, "targets": payload.targets}


IMPORT_DIR = "imports"


@router.post("/import/sales", response_model=ImportSalesResponse)
async def import_sales(
    db: Session = Depends(get_db),
    file: UploadFile = File(..., description="成約価格CSV（列は data/sales_import_sample.csv 参照）"),
    source: str = Query("manual", description="sale_listings.source に入る値"),
) -> ImportSalesResponse:
    """成約価格CSVをアップロードして取り込む（設計書 5.2 案A）。

    取り込んだ商品は即座に判定（matching）され、採用/除外が確定する。
    相場の再計算は /api/admin/compute-prices を叩くか、
    CLI の collect_prices --recompute-only を実行する。
    """
    if not file.filename or not file.filename.lower().endswith((".csv", ".txt")):
        raise HTTPException(status_code=400, detail="CSVファイルをアップロードしてください")

    upload_dir = Path(app_settings.storage_dir) / IMPORT_DIR
    upload_dir.mkdir(parents=True, exist_ok=True)
    stamp = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%d_%H%M%S")
    saved_path = upload_dir / f"{stamp}_{Path(file.filename).name}"

    with saved_path.open("wb") as out:
        shutil.copyfileobj(file.file, out)

    try:
        price_source = ManualCsvSource(saved_path)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from None

    price_source.source_code = source
    result = sales_ingest.ingest_all(db, price_source)
    db.commit()

    return ImportSalesResponse(
        cards_processed=result.cards_processed,
        fetched=result.fetched,
        inserted=result.inserted,
        updated=result.updated,
        adopted=result.adopted,
        excluded=result.excluded,
        csv_skipped_rows=price_source.skipped_rows,
        cards_without_data=result.skipped_cards,
    )


@router.post("/compute-prices", response_model=ComputePricesResponse)
def compute_prices(
    payload: ComputePricesRequest, db: Session = Depends(get_db)
) -> ComputePricesResponse:
    """取り込み済みデータから日次相場を計算し直す。

    しきい値（matching.score_threshold）や外れ値係数を変えた直後に叩くと、
    その日の daily_prices が新しい設定で上書きされる。
    """
    result = daily_pricing.compute_all(
        db,
        source_code=payload.source,
        target_date=payload.date,
        card_ids=payload.card_ids,
    )
    db.commit()
    return ComputePricesResponse(
        target_date=result.target_date,
        cards_processed=result.cards_processed,
        with_price=result.with_price,
        without_price=result.without_price,
    )
