"""成約商品の取り込みと判定（Phase 2）。

PriceSource から RawItem を受け取り、
  1. matching.evaluate で採用/除外を決める
  2. sale_listings に upsert する（UNIQUE(source, external_id) で重複登録しない）
までを行う。相場計算は daily_pricing.py の仕事。
"""

from __future__ import annotations

import dataclasses
import datetime as dt
import logging
from typing import Any

from sqlalchemy import func, select, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.collectors.price_source import PriceSource, RawItem
from app.models import Card, ListingStatus, SaleListing
from app.services import conditions, matching, settings_store

logger = logging.getLogger(__name__)

DESCRIPTION_EXCERPT_LEN = 500


@dataclasses.dataclass
class IngestResult:
    cards_processed: int = 0
    fetched: int = 0
    inserted: int = 0
    updated: int = 0
    adopted: int = 0
    excluded: int = 0
    skipped_cards: list[str] = dataclasses.field(default_factory=list)

    def merge(self, other: "IngestResult") -> None:
        self.cards_processed += other.cards_processed
        self.fetched += other.fetched
        self.inserted += other.inserted
        self.updated += other.updated
        self.adopted += other.adopted
        self.excluded += other.excluded
        self.skipped_cards.extend(other.skipped_cards)


@dataclasses.dataclass(frozen=True)
class MatchingConfig:
    weights: dict[str, int]
    threshold: int
    rarity_mismatch_excludes: bool
    image_enabled: bool

    @classmethod
    def from_db(cls, db: Session) -> "MatchingConfig":
        return cls(
            weights=dict(
                settings_store.get_setting(db, "matching.weights", matching.DEFAULT_WEIGHTS)
            ),
            threshold=int(
                settings_store.get_setting(db, "matching.score_threshold", matching.DEFAULT_THRESHOLD)
            ),
            rarity_mismatch_excludes=bool(
                settings_store.get_setting(db, "matching.rarity_mismatch_excludes", True)
            ),
            image_enabled=bool(settings_store.get_setting(db, "matching.image_enabled", False)),
        )


def eligible_cards(db: Session) -> list[Card]:
    """価格収集の対象カード。

    card_id が未入力のカードは検索キーを組み立てられないので対象外にする。
    誤ったキーで誤ったデータを集めるより、集めない方が正しい。
    """
    stmt = (
        select(Card)
        .where(Card.is_active.is_(True), Card.card_id.is_not(None))
        .order_by(Card.card_id)
    )
    return list(db.execute(stmt).scalars().all())


def _upsert_listing(
    db: Session,
    *,
    source_code: str,
    card: Card,
    item: RawItem,
    result: matching.MatchResult,
    now: dt.datetime,
) -> bool:
    """戻り値: 新規挿入なら True、既存更新なら False。"""
    values = {
        "source": source_code,
        "external_id": item.external_id,
        "card_pk": card.id,
        "url": item.url,
        "title": item.title,
        "description_excerpt": (item.description or "")[:DESCRIPTION_EXCERPT_LEN] or None,
        "price": item.price,
        "sold_at": item.sold_at,
        "image_url": item.image_url,
        "item_condition": item.item_condition,
        "condition_grade": conditions.classify(item.item_condition),
        "match_score": result.score,
        "is_adopted": result.is_adopted,
        "exclusion_reason": result.exclusion_reason,
        # CSVで入れるのは「売れた商品」なので sold として扱う
        "listing_status": ListingStatus.SOLD,
        "resolved_at": now,
        "collected_at": now,
        "raw": {**item.raw, "match": result.details},
    }

    stmt = insert(SaleListing).values(**values)
    stmt = stmt.on_conflict_do_update(
        index_elements=[SaleListing.source, SaleListing.external_id],
        set_={
            key: stmt.excluded[key]
            for key in values
            if key not in {"source", "external_id"}
        },
    )
    # PostgreSQL の慣用句: 挿入された行は xmax = 0、更新された行は 0 以外になる。
    # これで INSERT と UPDATE の内訳を追加クエリなしで判別できる。
    row = db.execute(stmt.returning(text("(xmax = 0) AS inserted"))).first()
    return bool(row[0]) if row else False


def ingest_card(
    db: Session,
    card: Card,
    source: PriceSource,
    *,
    config: MatchingConfig,
    limit: int,
    now: dt.datetime | None = None,
) -> IngestResult:
    now = now or dt.datetime.now(dt.timezone.utc)
    result = IngestResult(cards_processed=1)

    items = source.fetch_sold_items(card, limit)
    result.fetched = len(items)
    if not items:
        result.skipped_cards.append(card.card_id or card.konami_image_key)
        return result

    criteria = matching.CardCriteria.from_card(card)
    for item in items:
        verdict = matching.evaluate(
            criteria,
            title=item.title,
            description=item.description,
            weights=config.weights,
            threshold=config.threshold,
            rarity_mismatch_excludes=config.rarity_mismatch_excludes,
        )
        inserted = _upsert_listing(
            db, source_code=source.source_code, card=card, item=item, result=verdict, now=now
        )
        if inserted:
            result.inserted += 1
        else:
            result.updated += 1
        if verdict.is_adopted:
            result.adopted += 1
        else:
            result.excluded += 1

    return result


def ingest_all(
    db: Session,
    source: PriceSource,
    *,
    card_ids: list[str] | None = None,
    limit: int | None = None,
) -> IngestResult:
    config = MatchingConfig.from_db(db)
    scan_limit = limit or int(settings_store.get_setting(db, "pricing.max_scan_items", 120))
    now = dt.datetime.now(dt.timezone.utc)

    cards = eligible_cards(db)
    if card_ids:
        wanted = set(card_ids)
        cards = [c for c in cards if c.card_id in wanted]

    total = IngestResult()
    for card in cards:
        card_result = ingest_card(db, card, source, config=config, limit=scan_limit, now=now)
        total.merge(card_result)
        logger.debug(
            "%s: fetched=%d adopted=%d excluded=%d",
            card.card_id,
            card_result.fetched,
            card_result.adopted,
            card_result.excluded,
        )

    db.flush()
    return total


def match_stats(db: Session, card_pk: int, source_code: str) -> dict[str, Any]:
    """1カードぶんの採用/除外の内訳（管理画面用）。"""
    rows = db.execute(
        select(SaleListing.exclusion_reason, func.count())
        .where(SaleListing.card_pk == card_pk, SaleListing.source == source_code)
        .group_by(SaleListing.exclusion_reason)
    ).all()
    return {(reason or "adopted"): count for reason, count in rows}
