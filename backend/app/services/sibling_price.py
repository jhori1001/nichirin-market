"""パラレルの書き忘れを、値段で見分ける。

同じキャラ・同じレアリティで通常版とパラレル版がある場合、パラレルは
通常版の4〜10倍で売られている。ところが出品者が「パラレル」と書かないと、
文字の判定では通常版として採用されてしまう。

実データでは、冨岡義勇 UR（通常の真ん中の値 2,500円）に 25,500円・9,000円の
出品が並び、どれもパラレルの相場（約23,000円）の水準だった。
こうした出品が混ざると真ん中の値そのものが持ち上がり、本当は普通の値段の
1,000円前後の出品が「安すぎる外れ値」として逆に捨てられていた。

そこで、通常版なのに値段がパラレルの相場の一定割合以上のものは、
通常版としては数えない（除外理由 parallel_suspect）。

以前、自分の値段の幅を狭めて正常な取引まで落とした失敗がある（0011）。
今回は自分ではなく「対になるパラレルの相場」と比べるので、
普通の値段の出品を巻き込みにくい。対が無いカードには何もしない。
"""

from __future__ import annotations

import dataclasses
import datetime as dt
import logging
import statistics

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.models import Card, ListingStatus, SaleListing
from app.services import matching

logger = logging.getLogger(__name__)

REASON = "parallel_suspect"

# パラレルの相場のこの割合以上なら、通常版としては数えない。
# 通常とパラレルの差は4〜10倍（割合にして 0.1〜0.25）なので、
# 0.35 はパラレル寄りの値段だけを拾い、強気の通常版はなるべく残す線。
SUSPECT_RATIO = 0.35

# パラレル側の相場を出すのに要る最低件数と、使う期間
MIN_REFERENCE_SAMPLES = 3
REFERENCE_DAYS = 60


def _pair_key(card: Card) -> tuple:
    return (card.name, card.rarity, card.series, card.card_type)


def _median_price(db: Session, card_pk: int, source_code: str, now: dt.datetime) -> int | None:
    """そのカードで採用した出品の、値段の真ん中。販売中と、最近売れたもの。"""
    since = now - dt.timedelta(days=REFERENCE_DAYS)
    prices = db.execute(
        select(SaleListing.price).where(
            SaleListing.card_pk == card_pk,
            SaleListing.source == source_code,
            SaleListing.is_adopted.is_(True),
            or_(
                SaleListing.listing_status == ListingStatus.OPEN,
                (SaleListing.listing_status == ListingStatus.SOLD)
                & (SaleListing.sold_at >= since),
            ),
        )
    ).scalars().all()
    if len(prices) < MIN_REFERENCE_SAMPLES:
        return None
    return round(statistics.median(prices))


def parallel_references(
    db: Session, source_code: str, now: dt.datetime | None = None
) -> dict[int, int]:
    """通常版カードの card_pk → 対になるパラレルの相場（値段の真ん中）。

    パラレル側の採用には「パラレル」の表記が要るので、通常版の値段は混ざらない。
    対が無い、またはパラレル側の件数が足りないカードは含めない。
    """
    now = now or dt.datetime.now(dt.timezone.utc)
    cards = db.scalars(select(Card)).all()
    parallels = {_pair_key(c): c for c in cards if c.is_parallel and c.name}

    refs: dict[int, int] = {}
    for card in cards:
        if card.is_parallel or not card.name:
            continue
        pair = parallels.get(_pair_key(card))
        if pair is None:
            continue
        reference = _median_price(db, pair.id, source_code, now)
        if reference is not None:
            refs[card.id] = reference
    return refs


def apply(
    verdict: matching.MatchResult, price: int | None, reference: int | None
) -> matching.MatchResult:
    """文字の判定で採用になった出品を、値段で見直す。"""
    if not verdict.is_adopted or reference is None or price is None:
        return verdict
    if price < reference * SUSPECT_RATIO:
        return verdict
    return dataclasses.replace(
        verdict,
        is_adopted=False,
        exclusion_reason=REASON,
        details={**verdict.details, "parallel_reference": reference},
    )
