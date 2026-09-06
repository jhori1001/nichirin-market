"""API のレスポンススキーマ。"""

from __future__ import annotations

import datetime as dt
import uuid
from typing import Any

from pydantic import BaseModel, ConfigDict


class ConditionPrice(BaseModel):
    """状態（すべて / 完美品 / 傷あり）ごとの相場。"""

    grade: str
    label: str
    median_price: int | None = None
    average_price: int | None = None
    lowest_asking_price: int | None = None
    sample_count: int = 0
    asking_count: int = 0
    # 何日ぶりの成約から出した相場か（30 / 90）。画面に「過去30日」と添える
    window_days: int | None = None
    confidence: str | None = None
    diff_amount: int | None = None
    diff_ratio: float | None = None
    diff_label: str = "比較データなし"


class CardSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    konami_image_key: str
    card_id: str | None
    name: str | None
    rarity: str | None
    is_parallel: bool
    card_type: str
    battle_type: str | None
    series: str | None
    image_front_url: str | None
    image_front_path: str | None
    official_url: str | None
    is_active: bool
    is_master_complete: bool
    first_seen_at: dt.datetime
    last_seen_at: dt.datetime

    # Phase 2 以降で埋まる（Phase 1 では None）
    median_price: int | None = None
    average_price: int | None = None
    sample_count: int | None = None
    confidence: str | None = None
    surugaya_buy_price: int | None = None
    # 成約データが溜まるまでの目安（販売中の最安値）
    lowest_asking_price: int | None = None
    asking_count: int | None = None
    price_date: dt.date | None = None
    diff_amount: int | None = None
    diff_ratio: float | None = None
    diff_label: str = "比較データなし"

    # 状態別の相場（すべて / 完美品 / 傷あり）
    conditions: list[ConditionPrice] = []


class CardListResponse(BaseModel):
    total: int
    page: int
    per_page: int
    items: list[CardSummary]


class BatchOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    status: str
    started_at: dt.datetime
    finished_at: dt.datetime | None
    stats: dict[str, Any] | None
    error: str | None


class CrawlLogOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    batch_id: uuid.UUID | None
    job_name: str
    card_pk: int | None
    target_url: str | None
    status: str
    http_status: int | None
    message: str | None
    fetched_count: int
    adopted_count: int
    excluded_count: int
    started_at: dt.datetime
    duration_ms: int | None


class MasterStatus(BaseModel):
    complete: int
    total: int
    incomplete_cards: list[CardSummary]


class RecrawlRequest(BaseModel):
    targets: list[str] = ["konami"]
    skip_images: bool = False
    card_ids: list[str] | None = None


class SettingIn(BaseModel):
    key: str
    value: Any
    description: str | None = None


# ---------------------------------------------------------------- Phase 2


class PricePoint(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    date: dt.date
    median_price: int | None
    average_price: int | None
    min_price: int | None
    max_price: int | None
    sample_count: int
    excluded_count: int
    # 何日ぶんの成約から出した相場か（30 / 90）。出せなかった日は None
    window_days: int | None
    confidence: str | None
    lowest_asking_price: int | None
    asking_count: int
    condition_grade: str
    surugaya_buy_price: int | None


class PriceHistoryResponse(BaseModel):
    card_id: str | None
    konami_image_key: str
    source: str
    condition_grade: str
    range: str
    points: list[PricePoint]


class SaleListingOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    source: str
    external_id: str
    url: str | None
    title: str | None
    price: int
    sold_at: dt.datetime | None
    item_condition: str | None
    match_score: int | None
    is_adopted: bool
    exclusion_reason: str | None
    listing_status: str
    condition_grade: str
    item_condition_label: str | None = None
    collected_at: dt.datetime


class SalesResponse(BaseModel):
    card_id: str | None
    adopted_count: int
    excluded_count: int
    breakdown: dict[str, int]
    items: list[SaleListingOut]


class ImportSalesResponse(BaseModel):
    cards_processed: int
    fetched: int
    inserted: int
    updated: int
    adopted: int
    excluded: int
    csv_skipped_rows: list[str]
    cards_without_data: list[str]


class ComputePricesRequest(BaseModel):
    source: str = "manual"
    date: dt.date | None = None
    card_ids: list[str] | None = None


class ComputePricesResponse(BaseModel):
    target_date: dt.date | None
    cards_processed: int
    with_price: int
    without_price: int
