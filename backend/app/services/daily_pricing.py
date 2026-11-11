"""日次相場の算出と保存（設計書 11章）。

sale_listings（採用済み）→ 外れ値除去 → 統計量 → daily_prices に upsert。

外れ値かどうかは「その日にどの30件を見たか」で変わる日付依存の判断なので、
sale_listings.exclusion_reason には書き戻さない。
sale_listings.is_adopted はあくまで商品判定（matching）の結果を表す。
外れ値の件数は daily_prices.excluded_count に合算して記録する。
"""

from __future__ import annotations

import dataclasses
import datetime as dt
import logging
from collections import defaultdict
from zoneinfo import ZoneInfo

from sqlalchemy import and_, func, nulls_last, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.config import settings
from app.models import BuybackPrice, BuybackStatus, Card, DailyPrice, ListingStatus, SaleListing
from app.services import conditions, pricing, settings_store

logger = logging.getLogger(__name__)


@dataclasses.dataclass
class ComputeResult:
    target_date: dt.date | None = None
    cards_processed: int = 0
    with_price: int = 0
    without_price: int = 0
    total_samples: int = 0
    total_excluded: int = 0


def today_jst() -> dt.date:
    return dt.datetime.now(ZoneInfo(settings.tz)).date()


def _grade_filter(stmt, grade: str):
    """状態での絞り込み。all のときは全部（状態不明も含む）。"""
    if grade == conditions.GRADE_ALL:
        return stmt
    return stmt.where(SaleListing.condition_grade == grade)


def _grade_ok(condition_grade: str | None, grade: str) -> bool:
    return grade == conditions.GRADE_ALL or condition_grade == grade


@dataclasses.dataclass(frozen=True)
class _SoldRow:
    price: int
    condition_grade: str | None
    sold_at: dt.datetime | None
    sold_at_confirmed: bool


def _bulk_sold_rows(
    db: Session,
    card_pks: list[int],
    source_code: str,
    is_adopted: bool,
    since: dt.datetime,
) -> dict[int, list[_SoldRow]]:
    """全カードぶんの売却済み行を1回で読み、card_pk ごとにまとめる。

    新しい順（sold_at desc nulls_last, id desc）に並べておく。
    since より前の成約日は、いちばん広い期間（widest）よりさらに外なので
    どのカードの判定にも使われない。ここで先に落としておく。
    """
    if not card_pks:
        return {}
    stmt = (
        select(
            SaleListing.card_pk,
            SaleListing.price,
            SaleListing.condition_grade,
            SaleListing.sold_at,
            SaleListing.sold_at_confirmed,
        )
        .where(
            SaleListing.card_pk.in_(card_pks),
            SaleListing.source == source_code,
            SaleListing.listing_status == ListingStatus.SOLD,
            SaleListing.is_adopted.is_(is_adopted),
            SaleListing.sold_at.is_not(None),
            SaleListing.sold_at >= since,
        )
        .order_by(nulls_last(SaleListing.sold_at.desc()), SaleListing.id.desc())
    )
    by_card: dict[int, list[_SoldRow]] = defaultdict(list)
    for row in db.execute(stmt).all():
        by_card[row.card_pk].append(
            _SoldRow(row.price, row.condition_grade, row.sold_at, row.sold_at_confirmed)
        )
    return by_card


def _prices_in_window(
    rows: list[_SoldRow],
    grade: str,
    config: pricing.PricingConfig,
    now: dt.datetime,
) -> tuple[list[int], int | None]:
    """期間を区切って価格を集める。戻り値は (価格, 使った日数)。

    rows は widest（後述）の範囲まで事前に読み込み済みの、新しい順の一覧。
    既定の期間（21日）に売れたもので出す。件数が足りなければ、
    成約日が未確定のものも含めて同じ期間でもう一度試す。
    それでも足りなければ相場を出さない。
    fallback を別の日数にすると、そこまで広げる動きになる。
    「何日ぶんで出したか」を画面に添えるため、使った日数も返す。
    """
    # 同じ日数を2回引かないように重複を落とす。
    # 2つを同じ値にすることで「期間を広げない」設定にできる。
    windows = list(dict.fromkeys([config.window_days, config.window_days_fallback]))
    last: list[int] = []
    for days in windows:
        since = now - dt.timedelta(days=days)
        prices = [
            r.price
            for r in rows
            if _grade_ok(r.condition_grade, grade) and r.sold_at_confirmed and r.sold_at >= since
        ][: config.max_scan_items]
        last = prices
        if len(prices) >= config.min_samples_window:
            return prices, days

    # 広げても既定の件数に届かなかった場合。
    # 参考として出せる最低件数はあるなら、いちばん広い期間の結果を使う。
    if len(last) >= config.min_samples_publish:
        return last, windows[-1]

    # ここまでで使えるのは「成約日が確定している」ものだけだった。
    # backfill_sold_dates が積み残しを1日500件ずつ処理している途中で、
    # 確定は全体の3割ほど。確定を待つと大半のカードで相場が消えるので、
    # 未確定（発見日を仮の成約日にしている）も含めて最後にもう一度試す。
    #
    # 期間は効かせる。未確定の sold_at には「こちらが売却済みとして
    # 見つけた日時」が入っているので、実際の成約日ではないものの
    # 「それより前に売れた」ことは確かで、古いものを落とす上限には使える。
    widest = max(windows)
    since = now - dt.timedelta(days=widest)
    unconfirmed_included = [
        r.price for r in rows if _grade_ok(r.condition_grade, grade) and r.sold_at >= since
    ][: config.max_scan_items]
    if len(unconfirmed_included) >= config.min_samples_publish:
        return unconfirmed_included, widest

    return [], None


def _excluded_count(
    db: Session,
    card_pk: int,
    excluded_rows: list[_SoldRow],
    source_code: str,
    grade: str,
    *,
    since: dt.datetime | None,
) -> int:
    """売却済みだったが判定で落とした件数（セット品など）。

    採用件数と同じ期間で数える。片方だけ全期間にすると
    「採用 5 / 除外 40」のように辻褄の合わない並びになるため。

    since が None のとき（相場そのものが1件も出せなかったカード）だけは
    事前に読み込んだ widest 範囲の外まで数える必要があるため、そのカード
    ぶんだけ都度クエリを投げる（滅多に起きない上に、表示上の内訳にしか
    使わない値なので、ここは速さより単純さを優先する）。
    """
    if since is None:
        stmt = (
            select(func.count())
            .select_from(SaleListing)
            .where(
                SaleListing.card_pk == card_pk,
                SaleListing.source == source_code,
                SaleListing.listing_status == ListingStatus.SOLD,
                SaleListing.is_adopted.is_(False),
            )
        )
        return db.execute(_grade_filter(stmt, grade)).scalar_one()
    return sum(
        1
        for r in excluded_rows
        if _grade_ok(r.condition_grade, grade) and r.sold_at_confirmed and r.sold_at >= since
    )


# 販売中の平均・最安値・出品数に数える、出品からの日数の上限。
#
# 売れ残りの出品は、強気の値付けのまま1〜2か月放置されがちで、
# いまの相場より高い（実例: 通常UR 竈門炭治郎で、2か月前からの 6,500円・5,990円 が
# 平均を持ち上げていた。同じカードの最近の出品は 900〜1,500円）。
# 売れた・取り下げた出品には当てない（実際の取引だから）。
# 出品日が取れない出品は外さない（日付が無いだけで消えないように）。
MAX_LISTING_AGE_DAYS = 30


def _fresh(now: dt.datetime | None = None):
    """「出品から30日以内、または出品日が不明」の条件。"""
    now = now or dt.datetime.now(dt.timezone.utc)
    cutoff = now - dt.timedelta(days=MAX_LISTING_AGE_DAYS)
    return or_(SaleListing.listed_at.is_(None), SaleListing.listed_at >= cutoff)


def _bulk_asking_rows(
    db: Session, card_pks: list[int], source_code: str, now: dt.datetime
) -> dict[int, list[tuple[int, str | None]]]:
    """全カードぶんの「販売中」行を1回で読み、card_pk ごとにまとめる。

    新しく出品されたものから並べておく（_asking_prices が使っていた順序）。
    """
    if not card_pks:
        return {}
    stmt = (
        select(SaleListing.card_pk, SaleListing.price, SaleListing.condition_grade)
        .where(
            SaleListing.card_pk.in_(card_pks),
            SaleListing.source == source_code,
            SaleListing.listing_status == ListingStatus.OPEN,
            SaleListing.is_adopted.is_(True),
            _fresh(now),
        )
        .order_by(nulls_last(SaleListing.first_seen_at.desc()))
    )
    by_card: dict[int, list[tuple[int, str | None]]] = defaultdict(list)
    for row in db.execute(stmt).all():
        by_card[row.card_pk].append((row.price, row.condition_grade))
    return by_card


def _asking_stats(rows: list[tuple[int, str | None]], grade: str) -> tuple[int | None, int]:
    """販売中の最安値と件数。成約データが溜まるまでの目安として使う。"""
    prices = [price for price, condition_grade in rows if _grade_ok(condition_grade, grade)]
    if not prices:
        return None, 0
    return min(prices), len(prices)


def _asking_prices(rows: list[tuple[int, str | None]], grade: str) -> list[int]:
    """いま販売中で、商品判定に通った出品の価格。平均を出すのに使う。

    新しく出品されたものから並んでいる（計算は先頭の target_samples 件を使うため）。
    """
    return [price for price, condition_grade in rows if _grade_ok(condition_grade, grade)]


def asking_average(prices: list[int], config: pricing.PricingConfig) -> int | None:
    """販売中の平均。1件も無ければ出さない。

    1〜2件だと、1人が付けた強気な値段がそのまま「平均」になりうる
    （R・Cで成約300円のカードが1,222円と出ていたのと同じ失敗）。
    それでも「グラフが途切れるより、少ない件数でも出したほうがいい」と
    いう指示（2026-09-25）で、成約の相場とは別の緩いしきい値
    （min_samples_publish_asking、既定1件）を使う。
    """
    if len(prices) < config.min_samples_publish_asking:
        return None
    return pricing.compute_price_stats(prices, config).average_price


def asking_prices_on(
    db: Session,
    card_pk: int,
    source_code: str,
    grade: str,
    day: dt.date,
    fresh_only: bool = False,
) -> list[int]:
    """その日に販売中だったと言える出品の価格。過去の日付を埋めるときに使う。

    fresh_only=True のときは、毎日の計算（_bulk_asking_rows の _fresh）と同じく
    「その日から見て出品から30日以内、または出品日が不明」のものだけにする
    （2026-11-11 追加。毎日の計算と同じ値で過去を直したいとき用）。

    「その日に販売中だった」は、次の両方を満たすもの。
      - 最初に見つけた日から最後に見かけた日までの間に、その日が入っている
      - その日までに売れても、取り下げられてもいない

    2つめが要る。売れた出品は売り切れのまま検索結果に残り続けるので、
    「最後に見かけた日」だけで判断すると、売れたあとも毎日販売中として
    数えてしまう（実際に1,035件混ざり、販売中の平均が成約の平均近くまで
    下がっていた）。
    後から記録された出品を過去に混ぜることもない（0014 の二の舞を避ける）。
    """
    # 日付は日本時間で切る。UTCのままだと朝9時前の走査が前の日に数えられる
    def jst_day(column):
        return func.date(func.timezone(settings.tz, column))

    still_open_that_day = or_(
        SaleListing.listing_status == ListingStatus.OPEN,
        # 売れた出品は、売れた日より前だけ販売中。売れた日が分からなければ使わない
        and_(
            SaleListing.listing_status == ListingStatus.SOLD,
            SaleListing.sold_at.is_not(None),
            jst_day(SaleListing.sold_at) > day,
        ),
        # 取り下げは、取り下げに気づいた日より前だけ販売中
        and_(
            SaleListing.listing_status == ListingStatus.WITHDRAWN,
            SaleListing.resolved_at.is_not(None),
            jst_day(SaleListing.resolved_at) > day,
        ),
    )

    stmt = select(SaleListing.price).where(
        SaleListing.card_pk == card_pk,
        SaleListing.source == source_code,
        SaleListing.is_adopted.is_(True),
        SaleListing.first_seen_at.is_not(None),
        SaleListing.last_seen_at.is_not(None),
        jst_day(SaleListing.first_seen_at) <= day,
        jst_day(SaleListing.last_seen_at) >= day,
        still_open_that_day,
    ).order_by(nulls_last(SaleListing.first_seen_at.desc()))
    if fresh_only:
        since = day - dt.timedelta(days=MAX_LISTING_AGE_DAYS)
        stmt = stmt.where(
            or_(SaleListing.listed_at.is_(None), jst_day(SaleListing.listed_at) >= since)
        )
    return list(db.execute(_grade_filter(stmt, grade)).scalars().all())


def _bulk_latest_buyback(
    db: Session, card_pks: list[int], target_date: dt.date
) -> dict[int, int]:
    """グラフ用に daily_prices へ写す駿河屋買取価格（Phase 3 で埋まる）。

    カードごとの「target_date 以前でいちばん新しい行」を、全カードぶん1回で読む。
    """
    if not card_pks:
        return {}
    stmt = (
        select(BuybackPrice.card_pk, BuybackPrice.price, BuybackPrice.date)
        .where(
            BuybackPrice.card_pk.in_(card_pks),
            BuybackPrice.date <= target_date,
            BuybackPrice.status == BuybackStatus.PUBLISHED,
            BuybackPrice.price.is_not(None),
        )
        .order_by(BuybackPrice.date.desc())
    )
    latest: dict[int, int] = {}
    for row in db.execute(stmt).all():
        # 日付降順で読んでいるので、そのカードで初めて出た行が最新
        latest.setdefault(row.card_pk, row.price)
    return latest


def compute_for_card(
    db: Session,
    card: Card,
    *,
    source_code: str,
    target_date: dt.date,
    config: pricing.PricingConfig,
    sold_rows: list[_SoldRow],
    excluded_rows: list[_SoldRow],
    asking_rows: list[tuple[int, str | None]],
    buyback: int | None,
    now: dt.datetime,
) -> tuple[pricing.PriceStats, list[dict]]:
    """1カードぶんの日次相場を、状態別に3行（すべて/美品/傷あり）ぶん組み立てる。

    同じカードでも「新品」と「やや傷や汚れあり」では価格が大きく違うため、
    1つの中央値に混ぜると実態とずれる。呼び出し元には「すべて」の統計と、
    書き込み用の値（3行ぶん）を返す。書き込みは呼び出し元がまとめて行う
    （全カードぶんを1回の insert にまとめ、カードごとの往復を無くすため）。
    """
    all_stats: pricing.PriceStats | None = None
    rows: list[dict] = []

    for grade in conditions.PRICED_GRADES:
        prices, window_days = _prices_in_window(sold_rows, grade, config, now)
        stats = pricing.compute_price_stats(prices, config)
        since = now - dt.timedelta(days=window_days) if window_days else None
        excluded = (
            _excluded_count(db, card.id, excluded_rows, source_code, grade, since=since)
            + stats.outlier_count
        )
        lowest_asking, asking_count = _asking_stats(asking_rows, grade)
        # 販売中の平均。1人だけ極端な値段を付けても引きずられないよう、
        # 成約の相場と同じ外れ値の除き方を通す
        asking_avg = asking_average(_asking_prices(asking_rows, grade), config)

        rows.append(
            {
                "card_pk": card.id,
                "date": target_date,
                "source": source_code,
                "condition_grade": grade,
                "average_price": stats.average_price,
                "median_price": stats.median_price,
                "min_price": stats.min_price,
                "max_price": stats.max_price,
                "sample_count": stats.sample_count,
                "excluded_count": excluded,
                "window_days": window_days,
                "confidence": settings_store.confidence_label(db, stats.sample_count),
                "lowest_asking_price": lowest_asking,
                "asking_count": asking_count,
                "average_asking_price": asking_avg,
                # 買取価格は状態を区別しないので、どの行にも同じ値を入れる
                "surugaya_buy_price": buyback,
                "updated_at": func.now(),
            }
        )

        if grade == conditions.GRADE_ALL:
            all_stats = stats

    assert all_stats is not None
    return all_stats, rows


def compute_all(
    db: Session,
    *,
    source_code: str = "manual",
    target_date: dt.date | None = None,
    card_ids: list[str] | None = None,
) -> ComputeResult:
    target_date = target_date or today_jst()
    config = pricing.PricingConfig.from_settings(
        lambda key, default: settings_store.get_setting(db, key, default)
    )

    # card_id が無いのは本来「カードマスタが未整備（crawl_konami.py直後、
    # まだ手入力していない）」を表すので、本来はまだ値段を出さない。
    # 例外は「番号が印字されていないプロモカード」（rarity='PR'）。
    # こちらは未整備ではなく、番号自体がこのカードの属性として存在しない
    # （listing_tracker.scan_all_promo が別経路で出品を拾う、2026-10-11）。
    is_promo_without_number = and_(Card.card_id.is_(None), Card.rarity == "PR")
    stmt = select(Card).where(
        Card.is_active.is_(True), or_(Card.card_id.is_not(None), is_promo_without_number)
    )
    if card_ids:
        stmt = stmt.where(Card.card_id.in_(card_ids))
    cards = list(db.execute(stmt.order_by(nulls_last(Card.card_id))).scalars().all())

    result = ComputeResult(target_date=target_date)
    if not cards:
        db.flush()
        return result

    # ここから下は、カード1枚ずつDBへ何度も聞きに行く代わりに、
    # 要る範囲のデータを種類ごとに1回で読み、あとはメモリ上で処理する。
    # 120枚 × 3区分ぶんの往復（元は1枚あたり最大約19回）が、実質4回になる。
    card_pks = [c.id for c in cards]
    now = dt.datetime.now(dt.timezone.utc)
    widest_days = max(config.window_days, config.window_days_fallback)
    since = now - dt.timedelta(days=widest_days)

    sold_by_card = _bulk_sold_rows(db, card_pks, source_code, True, since)
    excluded_by_card = _bulk_sold_rows(db, card_pks, source_code, False, since)
    asking_by_card = _bulk_asking_rows(db, card_pks, source_code, now)
    buyback_by_card = _bulk_latest_buyback(db, card_pks, target_date)

    all_values: list[dict] = []
    for card in cards:
        stats, rows = compute_for_card(
            db,
            card,
            source_code=source_code,
            target_date=target_date,
            config=config,
            sold_rows=sold_by_card.get(card.id, []),
            excluded_rows=excluded_by_card.get(card.id, []),
            asking_rows=asking_by_card.get(card.id, []),
            buyback=buyback_by_card.get(card.id),
            now=now,
        )
        all_values.extend(rows)
        result.cards_processed += 1
        result.total_samples += stats.sample_count
        result.total_excluded += stats.outlier_count
        if stats.median_price is None:
            result.without_price += 1
        else:
            result.with_price += 1

    # 書き込みも1回にまとめる（元はカード×区分ごとに個別の upsert）
    write_stmt = insert(DailyPrice).values(all_values)
    write_stmt = write_stmt.on_conflict_do_update(
        index_elements=[
            DailyPrice.card_pk,
            DailyPrice.date,
            DailyPrice.source,
            DailyPrice.condition_grade,
        ],
        set_={
            key: write_stmt.excluded[key]
            for key in all_values[0]
            if key not in {"card_pk", "date", "source", "condition_grade"}
        },
    )
    db.execute(write_stmt)

    db.flush()
    logger.info(
        "日次相場を算出しました date=%s cards=%d 相場あり=%d",
        target_date,
        result.cards_processed,
        result.with_price,
    )
    return result
