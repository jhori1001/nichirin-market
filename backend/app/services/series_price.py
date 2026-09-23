"""番号は合っているのに弾が書いていない出品を、値段で見直す。

B6（2026-09-19）で、ambiguousカード（同名・同レア・同パラレル区分が他の弾にも
ある64枚）は、番号が一致していても「n弾」の文字か必殺技の名前が無いと確定
させないようにした。番号の書き間違いを見抜くためだったが、実際には出品者の
多くは番号は書いても弾までは書かない。1弾パラレル竈門炭治郎（A01-002）では、
9/17の2弾解禁後に採用された出品が「番号」を決め手にしたものだけになり、
新規の出品がほぼ全滅してグラフが止まった（2026-09-22）。

そこで、番号は一致しているのに弾の文字が無くて ambiguous_series に落ちた
出品だけ、自分の弾の相場と、対になる弾の相場を比べて見直す。自分の相場に
近ければ確定させ、相手の相場のほうが近ければ番号の書き間違いを疑って保留の
ままにする（sibling_price と同じ発想。文字ではなく値段で見抜く）。

番号すら書いていない出品（identified_without_id 止まり）は対象にしない。
弾違いの値段の差は、パラレル/通常版ほど大きくないため、番号という裏付けが
無いまま値段だけで弾を決めるのはリスクが高い。

相場は販売中と売れた価格を分けずに1本にまとめる。sibling_price（パラレル⇄
通常版）は両者の値段の水準が4〜10倍も違うので分けて比べる必要があったが、
同じカードの弾違いでは水準差がそこまで無い。分けると、まさにこの直しの
きっかけになった A01-002（販売中がグラフ止まりで2件しか無い）で「販売中の
件数が3件に満たない」→自分の相場が出せない→見直しが効かない、という
直したいはずの症状そのものが足かせになって自己救済できなかった
（2026-09-23、最初の実装で発覚）。
"""

from __future__ import annotations

import dataclasses
import datetime as dt
import logging
import statistics
from collections import defaultdict

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Card, ListingStatus, SaleListing
from app.services import matching, normalize

logger = logging.getLogger(__name__)

REASON = "ambiguous_series"

# 相手の相場を出すのに要る最低件数と、使う期間（sibling_price と同じ）
MIN_REFERENCE_SAMPLES = 3
REFERENCE_DAYS = 60


def _pair_key(card: Card) -> tuple:
    return (normalize.compact(card.name or ""), card.rarity, bool(card.is_parallel))


@dataclasses.dataclass(frozen=True)
class Reference:
    """このカードと、弾違いの相手カードの相場（値段の真ん中。販売中と売れたのを合わせた1本）。"""

    own: int | None
    other: int | None


def _median(prices: list[int]) -> int | None:
    if len(prices) < MIN_REFERENCE_SAMPLES:
        return None
    return round(statistics.median(prices))


def _prices(db: Session, card_pk: int, source_code: str, now: dt.datetime) -> list[int]:
    base = select(SaleListing.price).where(
        SaleListing.card_pk == card_pk,
        SaleListing.source == source_code,
        SaleListing.is_adopted.is_(True),
    )
    asking = db.execute(base.where(SaleListing.listing_status == ListingStatus.OPEN)).scalars().all()
    since = now - dt.timedelta(days=REFERENCE_DAYS)
    sold = db.execute(
        base.where(
            SaleListing.listing_status == ListingStatus.SOLD,
            SaleListing.sold_at >= since,
        )
    ).scalars().all()
    return [*asking, *sold]


def series_references(
    db: Session, source_code: str, now: dt.datetime | None = None
) -> dict[int, Reference]:
    """card_pk → 自分の弾と、弾違いの相手の弾の相場。

    弾違いの相手がいない、または自分側の件数が足りないカードは含めない。
    """
    now = now or dt.datetime.now(dt.timezone.utc)
    cards = db.scalars(select(Card)).all()

    groups: dict[tuple, list[Card]] = defaultdict(list)
    for card in cards:
        if not card.name:
            continue
        groups[_pair_key(card)].append(card)

    refs: dict[int, Reference] = {}
    for group in groups.values():
        if len(group) < 2:
            continue
        for card in group:
            others = [other for other in group if other.id != card.id]
            own_prices = _prices(db, card.id, source_code, now)
            other_prices: list[int] = []
            for other in others:
                other_prices.extend(_prices(db, other.id, source_code, now))
            own = _median(own_prices)
            if own is None:
                continue
            refs[card.id] = Reference(own=own, other=_median(other_prices))
    return refs


def apply(
    verdict: matching.MatchResult,
    price: int | None,
    reference: Reference | None,
) -> matching.MatchResult:
    """ambiguous_series で保留になった、番号一致の出品だけを値段で見直す。"""
    if verdict.exclusion_reason != REASON or reference is None or price is None:
        return verdict
    if not verdict.details.get("card_id_seen"):
        # 番号すら書いていない出品は、値段だけでは弾を決められない
        return verdict
    if reference.own is None:
        return verdict
    if reference.other is not None and abs(price - reference.other) <= abs(price - reference.own):
        # 相手の弾の相場のほうが近いか同じ → 番号の書き間違いを疑い、保留のまま
        return verdict

    return dataclasses.replace(
        verdict,
        is_adopted=True,
        exclusion_reason=None,
        details={
            **verdict.details,
            "series_reference": reference.own,
            "series_reference_other": reference.other,
        },
    )
