"""パラレル表記の間違いを、対になるカードの値段で見分ける。

同じキャラ・同じレアリティで通常版とパラレル版がある場合、パラレルは
通常版の4〜10倍で売られている。出品者の書いた「パラレル」の有無が
間違っていると、文字の判定だけでは反対側のカードに入ってしまう。

**書き忘れ**（通常版カードに、パラレルの出品が入る）
実データでは、冨岡義勇 UR（通常の真ん中の値 2,500円）に 25,500円・9,000円の
出品が並び、どれもパラレルの相場（約23,000円）の水準だった。
こうした出品が混ざると真ん中の値そのものが持ち上がり、本当は普通の値段の
1,000円前後の出品が「安すぎる外れ値」として逆に捨てられていた。
→ パラレルの相場の一定割合以上なら、通常版としては数えない（parallel_suspect）。

**書きすぎ**（パラレルカードに、通常版の出品が入る）
2弾の発売直後、1弾パラレル竈門禰豆子（A01-004、相場 約7,000円）に
1,050円・1,100円の出品が入った。同じ日の2弾の通常 UR（A02-003）が
1,099〜1,200円で、値段も日付も一致していた。2弾の通常 UR に出品者が
「パラレル」と書いたもので、本来のカードからは parallel_mismatch で弾かれ、
行き場を失って1弾のパラレルに吸い込まれていた。
弾も番号も書いていないので、文字では見分けられない。
→ 通常版の相場の水準の値段なら、パラレルとしては数えない（normal_suspect）。

以前、自分の値段の幅を狭めて正常な取引まで落とした失敗がある（0011）。
どちらも自分ではなく「対になるカードの相場」と比べるので、
普通の値段の出品を巻き込みにくい。対が無いカードには何もしない。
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
from app.services import matching

logger = logging.getLogger(__name__)

REASON = "parallel_suspect"
NORMAL_REASON = "normal_suspect"

# パラレルの相場のこの割合以上なら、通常版としては数えない。
# 通常とパラレルの差は4〜10倍（割合にして 0.1〜0.25）なので、
# 0.35 はパラレル寄りの値段だけを拾い、強気の通常版はなるべく残す線。
SUSPECT_RATIO = 0.35

# 通常版の相場のこの倍率以下なら、パラレルとしては数えない。
# 通常とパラレルの差は、販売中で4〜10倍、売れた価格でも2〜3倍ある
# （炭治郎 UR: 通常の成約 約2,300円、パラレルの成約 約5,650円）。
# いちばん差が縮む売れた価格でも本物のパラレルを落とさないよう、
# 差の下限（2倍）より内側の 1.5倍で切る。
NORMAL_SUSPECT_RATIO = 1.5

# パラレル側の相場を出すのに要る最低件数と、使う期間
MIN_REFERENCE_SAMPLES = 3
REFERENCE_DAYS = 60


def _pair_key(card: Card) -> tuple:
    return (card.name, card.rarity, card.series, card.card_type)


@dataclasses.dataclass(frozen=True)
class Reference:
    """対になるカードの相場。比べる相手は、同じ種類の値段にそろえる。

    販売中の値段と売れた値段は水準が違う（冨岡義勇 UR パラレルで
    販売中の真ん中 約23,000円、売れた価格を混ぜると 10,500円）。
    混ぜた相場と比べると線が下がりすぎて、通常版の普通の値段
    （炭治郎 UR の 2,222円など）まで落ちた。
    """

    asking: int | None  # 販売中・取り下げの出品と比べる
    sold: int | None  # 売れた出品と比べる
    # 相手がパラレルか（＝これは通常版カードに付く参照で、高すぎを疑う）、
    # 相手が通常版か（＝これはパラレルカードに付く参照で、安すぎを疑う）
    sibling_is_parallel: bool = True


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


def sibling_references(
    db: Session, source_code: str, now: dt.datetime | None = None
) -> dict[int, Reference]:
    """カードの card_pk → 対になるもう一方の相場（値段の真ん中）。

    通常版カードにはパラレルの相場を、パラレルカードには通常版の相場を返す。
    対が無い、または相手側の件数が足りないカードは含めない。
    """
    now = now or dt.datetime.now(dt.timezone.utc)
    cards = db.scalars(select(Card)).all()

    pairs: dict[tuple, dict[bool, Card]] = defaultdict(dict)
    for card in cards:
        if not card.name:
            continue
        pairs[_pair_key(card)][bool(card.is_parallel)] = card

    refs: dict[int, Reference] = {}
    for pair in pairs.values():
        for is_parallel, card in pair.items():
            other = pair.get(not is_parallel)
            if other is None:
                continue
            reference = dataclasses.replace(
                _reference(db, other.id, source_code, now),
                sibling_is_parallel=bool(other.is_parallel),
            )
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

    sold は、その出品が売れたものかどうか。
    """
    if not verdict.is_adopted or reference is None or price is None:
        return verdict

    if reference.sibling_is_parallel:
        # 通常版カード側。パラレルの相場に近い高値は、通常版としては数えない。
        #
        # 売れた価格では、通常版とパラレルの差が2〜3倍まで縮む
        # （炭治郎 UR: 通常の成約 約2,300円、パラレルの成約 約5,650円）。
        # この差で線を引くと、通常版の普通の成約まで落ちた（試しに流して確認）。
        # 画面の相場は販売中の平均なので、販売中の出品だけ見直せば足りる。
        if sold:
            return verdict
        line = reference.asking
        if line is None or price < line * SUSPECT_RATIO:
            return verdict
        reason = REASON
    else:
        # パラレルカード側。通常版の水準の安値は、パラレルとしては数えない。
        # こちらは売れた出品にも当てる。実際に混入したのは売れた出品だった。
        line = reference.sold if sold else reference.asking
        if line is None or price > line * NORMAL_SUSPECT_RATIO:
            return verdict
        reason = NORMAL_REASON

    return dataclasses.replace(
        verdict,
        is_adopted=False,
        exclusion_reason=reason,
        details={**verdict.details, "sibling_reference": line},
    )
