"""カード一覧・詳細 API。

相場が未取得のカードは相場欄が None になり、信頼度は「相場データなし」になる。
"""

from __future__ import annotations

import datetime as dt

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, nulls_last, or_, select, tuple_
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import Card, DailyPrice, SaleListing
from app.schemas import (
    CardListResponse,
    CardSummary,
    ConditionPrice,
    PriceHistoryResponse,
    PricePoint,
    SaleListingOut,
    SalesResponse,
)
from app.services import conditions, daily_pricing

router = APIRouter(prefix="/api/cards", tags=["cards"])

SORT_KEYS = {
    "card_id",
    "price_desc",
    "price_asc",
    "change_desc",
    "change_asc",
    "buyback_desc",
    "recent",
}


def _latest_prices(db: Session, card_ids: list[int]) -> dict[int, dict[str, DailyPrice]]:
    """カードごと・状態ごとの最新 daily_prices。

    最新日は「すべて(all)」の行で決め、その日の全状態の行をまとめて取る
    （状態によって最終更新日がずれないようにするため）。
    """
    if not card_ids:
        return {}
    latest_dates = (
        select(DailyPrice.card_pk, func.max(DailyPrice.date).label("max_date"))
        .where(
            DailyPrice.card_pk.in_(card_ids),
            DailyPrice.condition_grade == conditions.GRADE_ALL,
        )
        .group_by(DailyPrice.card_pk)
        .subquery()
    )
    rows = (
        db.execute(
            select(DailyPrice).join(
                latest_dates,
                (DailyPrice.card_pk == latest_dates.c.card_pk)
                & (DailyPrice.date == latest_dates.c.max_date),
            )
        )
        .scalars()
        .all()
    )
    result: dict[int, dict[str, DailyPrice]] = {}
    for row in rows:
        result.setdefault(row.card_pk, {})[row.condition_grade] = row
    return result


def _prev_prices(
    db: Session, latest: dict[int, dict[str, DailyPrice]]
) -> dict[int, dict[str, DailyPrice]]:
    """前日データ。前日比の計算に使う。無ければ空。

    カードごとに引くとDBへの往復が枚数ぶん発生するため（クラウドDBだと1往復
    200ms近くかかる）、(カード, 前日, ソース) の組をまとめて1回で引く。
    """
    keys = [
        (card_pk, today.date - dt.timedelta(days=1), today.source)
        for card_pk, by_grade in latest.items()
        if (today := by_grade.get(conditions.GRADE_ALL)) is not None
    ]
    if not keys:
        return {}
    rows = (
        db.execute(
            select(DailyPrice).where(
                tuple_(DailyPrice.card_pk, DailyPrice.date, DailyPrice.source).in_(keys)
            )
        )
        .scalars()
        .all()
    )
    result: dict[int, dict[str, DailyPrice]] = {}
    for row in rows:
        result.setdefault(row.card_pk, {})[row.condition_grade] = row
    return result


def _condition_price(
    grade: str, today: DailyPrice | None, prev: DailyPrice | None
) -> ConditionPrice:
    item = ConditionPrice(grade=grade, label=conditions.grade_label(grade))
    if today is not None:
        item.median_price = today.median_price
        item.average_price = today.average_price
        item.lowest_asking_price = today.lowest_asking_price
        item.sample_count = today.sample_count
        item.asking_count = today.asking_count
        item.window_days = today.window_days
        item.confidence = today.confidence
    if today and prev and prev.median_price and today.median_price:
        item.diff_amount = today.median_price - prev.median_price
        item.diff_ratio = round(item.diff_amount / prev.median_price * 100, 1)
        sign = "+" if item.diff_amount >= 0 else ""
        item.diff_label = f"{sign}{item.diff_amount:,}円 ({sign}{item.diff_ratio:.1f}%)"
    return item


def _to_summary(
    card: Card,
    latest: dict[str, DailyPrice] | None,
    prev: dict[str, DailyPrice] | None,
) -> CardSummary:
    latest = latest or {}
    prev = prev or {}
    summary = CardSummary(
        id=card.id,
        konami_image_key=card.konami_image_key,
        card_id=card.card_id,
        name=card.name,
        rarity=card.rarity,
        is_parallel=card.is_parallel,
        card_type=card.card_type,
        battle_type=card.battle_type,
        series=card.series,
        image_front_url=card.image_front_url,
        image_front_path=card.image_front_path,
        official_url=card.official_url,
        is_active=card.is_active,
        is_master_complete=card.is_master_complete,
        first_seen_at=card.first_seen_at,
        last_seen_at=card.last_seen_at,
        conditions=[
            _condition_price(grade, latest.get(grade), prev.get(grade))
            for grade in conditions.PRICED_GRADES
        ],
    )

    # 上位の項目は「すべて」の値（従来どおり）
    overall = next((c for c in summary.conditions if c.grade == conditions.GRADE_ALL), None)
    today_all = latest.get(conditions.GRADE_ALL)
    if overall is not None:
        summary.median_price = overall.median_price
        summary.average_price = overall.average_price
        summary.sample_count = overall.sample_count
        summary.confidence = overall.confidence
        summary.lowest_asking_price = overall.lowest_asking_price
        summary.asking_count = overall.asking_count
        summary.diff_amount = overall.diff_amount
        summary.diff_ratio = overall.diff_ratio
        summary.diff_label = overall.diff_label
    if today_all is not None:
        summary.surugaya_buy_price = today_all.surugaya_buy_price
        summary.price_date = today_all.date
    return summary


@router.get("", response_model=CardListResponse)
def list_cards(
    db: Session = Depends(get_db),
    q: str | None = Query(None, description="カード名 / カードID の部分一致"),
    series: str | None = None,
    rarity: str | None = None,
    card_type: str | None = None,
    is_parallel: bool | None = None,
    include_inactive: bool = False,
    sort: str = Query("card_id", description=f"{sorted(SORT_KEYS)}"),
    page: int = Query(1, ge=1),
    per_page: int = Query(50, ge=1, le=200),
) -> CardListResponse:
    if sort not in SORT_KEYS:
        raise HTTPException(status_code=400, detail=f"sort は {sorted(SORT_KEYS)} のいずれかです")

    stmt = select(Card)
    if not include_inactive:
        stmt = stmt.where(Card.is_active.is_(True))
    if q:
        pattern = f"%{q}%"
        stmt = stmt.where(or_(Card.name.ilike(pattern), Card.card_id.ilike(pattern)))
    if series:
        stmt = stmt.where(Card.series == series)
    if rarity:
        stmt = stmt.where(Card.rarity == rarity)
    if card_type:
        stmt = stmt.where(Card.card_type == card_type)
    if is_parallel is not None:
        stmt = stmt.where(Card.is_parallel.is_(is_parallel))

    total = db.execute(select(func.count()).select_from(stmt.subquery())).scalar_one()

    # 相場に依存しない並びはSQLで、相場に依存する並びは取得後にPythonで行う
    if sort == "recent":
        stmt = stmt.order_by(Card.first_seen_at.desc())
    else:
        stmt = stmt.order_by(Card.card_id.is_(None), Card.card_id, Card.konami_image_key)

    price_sorts = {"price_desc", "price_asc", "change_desc", "change_asc", "buyback_desc"}
    if sort in price_sorts:
        cards = db.execute(stmt).scalars().all()
    else:
        cards = db.execute(stmt.offset((page - 1) * per_page).limit(per_page)).scalars().all()

    latest = _latest_prices(db, [c.id for c in cards])
    prev = _prev_prices(db, latest)
    items = [_to_summary(c, latest.get(c.id), prev.get(c.id)) for c in cards]

    if sort in price_sorts:
        def sort_key(item: CardSummary) -> tuple[int, float]:
            if sort in {"price_desc", "price_asc"}:
                value = item.median_price
            elif sort == "buyback_desc":
                value = item.surugaya_buy_price
            else:
                value = item.diff_ratio
            # 値なしは常に末尾へ
            return (0 if value is not None else 1, -(value or 0) if "desc" in sort else (value or 0))

        items.sort(key=sort_key)
        items = items[(page - 1) * per_page : page * per_page]

    return CardListResponse(total=total, page=page, per_page=per_page, items=items)


def _resolve_card(db: Session, identifier: str) -> Card:
    """card_id（A01-001）でも konami_image_key でも内部IDでも引けるようにする。"""
    stmt = select(Card).where(
        or_(
            Card.card_id == identifier,
            Card.konami_image_key == identifier,
            Card.id == (int(identifier) if identifier.isdigit() else -1),
        )
    )
    card = db.execute(stmt).scalars().first()
    if card is None:
        raise HTTPException(status_code=404, detail="カードが見つかりません")
    return card


@router.get("/{identifier}", response_model=CardSummary)
def get_card(identifier: str, db: Session = Depends(get_db)) -> CardSummary:
    card = _resolve_card(db, identifier)

    latest = _latest_prices(db, [card.id])
    prev = _prev_prices(db, latest)
    return _to_summary(card, latest.get(card.id), prev.get(card.id))


RANGE_DAYS: dict[str, int | None] = {"7d": 7, "30d": 30, "90d": 90, "all": None}


@router.get("/{identifier}/prices", response_model=PriceHistoryResponse)
def get_price_history(
    identifier: str,
    db: Session = Depends(get_db),
    range: str = Query("30d", description="7d / 30d / 90d / all"),
    source: str = Query("yahoo_flea"),
    condition: str = Query("all", description="all / mint（完美品） / damaged（傷あり）"),
) -> PriceHistoryResponse:
    """グラフ用の時系列。メルカリ成約中央値と駿河屋買取価格を同じ配列で返す。"""
    if range not in RANGE_DAYS:
        raise HTTPException(status_code=400, detail=f"range は {list(RANGE_DAYS)} のいずれかです")

    card = _resolve_card(db, identifier)

    if condition not in conditions.PRICED_GRADES:
        raise HTTPException(
            status_code=400, detail=f"condition は {list(conditions.PRICED_GRADES)} のいずれかです"
        )

    stmt = select(DailyPrice).where(
        DailyPrice.card_pk == card.id,
        DailyPrice.source == source,
        DailyPrice.condition_grade == condition,
    )
    days = RANGE_DAYS[range]
    if days is not None:
        since = daily_pricing.today_jst() - dt.timedelta(days=days - 1)
        stmt = stmt.where(DailyPrice.date >= since)

    rows = db.execute(stmt.order_by(DailyPrice.date)).scalars().all()
    return PriceHistoryResponse(
        card_id=card.card_id,
        konami_image_key=card.konami_image_key,
        source=source,
        condition_grade=condition,
        range=range,
        points=[PricePoint.model_validate(row) for row in rows],
    )


@router.get("/{identifier}/sales", response_model=SalesResponse)
def get_sales(
    identifier: str,
    db: Session = Depends(get_db),
    source: str = Query("yahoo_flea"),
    limit: int = Query(60, ge=1, le=200),
    include_excluded: bool = Query(False, description="除外された商品も返す"),
    condition: str = Query("all", description="all / mint（完美品） / damaged（傷あり）"),
) -> SalesResponse:
    """相場の根拠になった成約明細。除外理由の内訳も返す（判定のデバッグ用）。"""
    card = _resolve_card(db, identifier)

    base = select(SaleListing).where(
        SaleListing.card_pk == card.id, SaleListing.source == source
    )
    if not include_excluded:
        base = base.where(SaleListing.is_adopted.is_(True))
    if condition != conditions.GRADE_ALL:
        base = base.where(SaleListing.condition_grade == condition)

    rows = (
        db.execute(
            base.order_by(
                SaleListing.is_adopted.desc(),
                nulls_last(SaleListing.sold_at.desc()),
                SaleListing.id.desc(),
            ).limit(limit)
        )
        .scalars()
        .all()
    )

    # 内訳も、表示している状態に合わせて絞る（表と数が食い違わないように）
    count_stmt = (
        select(SaleListing.exclusion_reason, func.count())
        .where(SaleListing.card_pk == card.id, SaleListing.source == source)
        .group_by(SaleListing.exclusion_reason)
    )
    if condition != conditions.GRADE_ALL:
        count_stmt = count_stmt.where(SaleListing.condition_grade == condition)
    counts = db.execute(count_stmt).all()
    breakdown = {(reason or "adopted"): count for reason, count in counts}

    return SalesResponse(
        card_id=card.card_id,
        adopted_count=breakdown.get("adopted", 0),
        excluded_count=sum(v for k, v in breakdown.items() if k != "adopted"),
        breakdown=breakdown,
        items=[
            SaleListingOut.model_validate(row).model_copy(
                update={"item_condition_label": conditions.condition_label(row.item_condition)}
            )
            for row in rows
        ],
    )
