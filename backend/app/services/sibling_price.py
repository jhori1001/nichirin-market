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

from sqlalchemy import select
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


@dataclasses.dataclass(frozen=True)
class Reference:
    """対になるパラレルの相場。比べる相手は、同じ種類の値段にそろえる。

    販売中の値段と売れた値段は水準が違う（冨岡義勇 UR パラレルで
    販売中の真ん中 約23,000円、売れた価格を混ぜると 10,500円）。
    混ぜた相場と比べると線が下がりすぎて、通常版の普通の値段
    （炭治郎 UR の 2,222円など）まで落ちた。
    """

    asking: int | None  # 販売中・取り下げの出品と比べる
    sold: int | None  # 売れた出品と比べる


def _median(prices: list[int]) -> int | None:
    if len(prices) < MIN_REFERENCE_SAMPLES:
        return None
    return round(statistics.median(prices))


def _reference(db: Session, card_pk: int, source_code: str, now: dt.datetime) -> Reference:
    """パラレル側で採用した出品の、値段の真ん中を販売中と売れたもので別々に。"""
    base = select(SaleListing.price).where(
        SaleListing.card_pk == card_pk,
        SaleListing.source == source_code,
        SaleListing.is_adopted.is_(True),
    )
    asking = db.execute(
        base.where(SaleListing.listing_status == ListingStatus.OPEN)
    ).scalars().all()
    since = now - dt.timedelta(days=REFERENCE_DAYS)
    sold = db.execute(
        base.where(
            SaleListing.listing_status == ListingStatus.SOLD,
            SaleListing.sold_at >= since,
        )
    ).scalars().all()
    return Reference(asking=_median(list(asking)), sold=_median(list(sold)))


def parallel_references(
    db: Session, source_code: str, now: dt.datetime | None = None
) -> dict[int, Reference]:
    """通常版カードの card_pk → 対になるパラレルの相場（値段の真ん中）。

    パラレル側の採用には「パラレル」の表記が要るので、通常版の値段は混ざらない。
    対が無い、またはパラレル側の件数が足りないカードは含めない。
    """
    now = now or dt.datetime.now(dt.timezone.utc)
    cards = db.scalars(select(Card)).all()
    parallels = {_pair_key(c): c for c in cards if c.is_parallel and c.name}

    refs: dict[int, Reference] = {}
    for card in cards:
        if card.is_parallel or not card.name:
            continue
        pair = parallels.get(_pair_key(card))
        if pair is None:
            continue
        reference = _reference(db, pair.id, source_code, now)
        if reference.asking is not None or reference.sold is not None:
            refs[card.id] = reference
    return refs


def apply(
    verdict: matching.MatchResult,
    price: int | None,
    reference: Reference | None,
    *,
    sold: bool,
) -> matching.MatchResult:
    """文字の判定で採用になった出品を、値段で見直す。

    sold は、その出品が売れたものかどうか。売れたものには当てない。

    売れた価格では、通常版とパラレルの差が2〜3倍まで縮む
    （炭治郎 UR: 通常の成約 約2,300円、パラレルの成約 約5,650円）。
    この差で線を引くと、通常版の普通の成約まで落ちた（試しに流して確認）。
    画面の相場は販売中の平均なので、販売中の出品だけ見直せば足りる。
    """
    if sold or not verdict.is_adopted or reference is None or price is None:
        return verdict
    line = reference.asking
    if line is None or price < line * SUSPECT_RATIO:
        return verdict
    return dataclasses.replace(
        verdict,
        is_adopted=False,
        exclusion_reason=REASON,
        details={**verdict.details, "parallel_reference": line},
    )
