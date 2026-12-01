"""Yahoo!フリマの出品追跡（Phase 2改）。

■ なぜ追跡方式なのか
Yahoo!フリマは robots.txt で「売却済みだけを絞り込む検索」を禁止している
（`Disallow: /search/*?*sold=`）。禁止パスは踏まない方針なので、代わりに

    1. 販売中(open)の出品を毎日記録する          … /search/<キーワード>（許可）
    2. 前回見えていたのに今回消えた出品を洗い出す  … DBだけで完結
    3. その出品の個別ページを確認する              … /item/<id>（許可）
    4. 売れていれば sold として成約価格を確定する

という手順をとる。禁止パスを一切踏まずに成約価格が得られる。
代償として、運用開始日より前の履歴は取れない。
"""

from __future__ import annotations

import dataclasses
import datetime as dt
import logging
from collections import defaultdict

from sqlalchemy import and_, case, func, or_, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.collectors.http import CrawlError
from app.collectors.yahoo_flea import FleaListing, YahooFleaCollector, YahooFleaError
from app.db import session_scope
from app.models import Card, ListingStatus, SaleListing, SaleSource
from app.services import (
    conditions,
    matching,
    normalize,
    series_price,
    settings_store,
    sibling_price,
)
from app.services.sales_ingest import MatchingConfig

logger = logging.getLogger(__name__)

DEFAULT_KEYWORD_SUFFIX = "日輪バトルスラッシュ"

JST = dt.timezone(dt.timedelta(hours=9))

# 収録弾の発売日（その日の0時から、その弾のカードが世に出る）。
#
# 弾をまたいで同じ名前・同じレアリティのカードが並ぶようになったので、
# 「この日より前の出品なら、まだその弾は存在しなかった」という線引きに使う。
# ここに無い弾は、公式一覧でそのカードを初めて見た日で代用する
# （クローラーが気づくのは発売の前日のこともあり、代用だと少し早まる）。
#
# 新しい弾が出たら1行足す。
SERIES_RELEASED_ON: dict[str, dt.date] = {
    "2弾": dt.date(2026, 9, 17),
    # 公式のお知らせ「2026年12月3日(木)より、3弾カードが登場！」（2026-12-01 に足した）
    "3弾": dt.date(2026, 12, 3),
}


@dataclasses.dataclass
class ScanResult:
    cards_processed: int = 0
    listings_found: int = 0
    inserted: int = 0
    updated: int = 0
    adopted: int = 0
    excluded: int = 0
    cards_without_hits: list[str] = dataclasses.field(default_factory=list)
    failed_cards: list[str] = dataclasses.field(default_factory=list)

    def merge(self, other: "ScanResult") -> None:
        self.cards_processed += other.cards_processed
        self.listings_found += other.listings_found
        self.inserted += other.inserted
        self.updated += other.updated
        self.adopted += other.adopted
        self.excluded += other.excluded
        self.cards_without_hits.extend(other.cards_without_hits)
        self.failed_cards.extend(other.failed_cards)


@dataclasses.dataclass
class ResolveResult:
    checked: int = 0
    sold: int = 0
    withdrawn: int = 0
    still_open: int = 0
    errors: int = 0
    unknown_statuses: list[str] = dataclasses.field(default_factory=list)


def ambiguity_cutoffs(db: Session) -> dict[int, dt.datetime | None]:
    """弾の取り違えが起きるカードと、その「いつより前なら安全か」の境目。

    2弾から、同じ名前・同じレアリティ・同じパラレル区分のカードが
    1弾にも2弾にもあるようになった（竈門炭治郎 UR は A01-001 と A02-001。
    120枚中64枚がこれに当たる）。番号も弾も書いていない出品は、
    どちらのカードなのか決めようがない。

    ただし、ぶつかる相手の弾がまだ発売されていなかった頃の出品なら、
    このカードで確定できる。返す値はその境目で、
    「相手の弾が発売された日時」のうちいちばん早いもの。
    None は「いつの出品でも決められない」。

    ここに出てこないカードは、名前とレアリティだけで1枚に決まる（従来どおり）。
    """
    cards = list(db.execute(select(Card).where(Card.is_active.is_(True))).scalars())

    # 弾ごとの出発点。発売日が分かっていればその日の0時（JST）。
    # 分からない弾は、公式一覧でそのカードを初めて見た日時で代用する。
    series_start: dict[str, dt.datetime] = {}
    for card in cards:
        if not card.series:
            continue
        released = SERIES_RELEASED_ON.get(card.series)
        if released is not None:
            series_start[card.series] = dt.datetime.combine(released, dt.time.min, tzinfo=JST)
            continue
        if card.first_seen_at:
            current = series_start.get(card.series)
            if current is None or card.first_seen_at < current:
                series_start[card.series] = card.first_seen_at

    groups: dict[tuple[str, str | None, bool], list[Card]] = defaultdict(list)
    for card in cards:
        if not card.name:
            continue
        groups[(normalize.compact(card.name), card.rarity, bool(card.is_parallel))].append(card)

    cutoffs: dict[int, dt.datetime | None] = {}
    for group in groups.values():
        if len(group) < 2:
            continue
        for card in group:
            rivals = [other for other in group if other.id != card.id]
            # 同じ弾の中で重複しているなら、日付では分けられない
            if any(other.series == card.series for other in rivals):
                cutoffs[card.id] = None
                continue
            starts = [
                series_start[other.series]
                for other in rivals
                if other.series and other.series in series_start
            ]
            cutoffs[card.id] = min(starts) if starts else None
    return cutoffs


def is_ambiguous(
    cutoffs: dict[int, dt.datetime | None],
    card_pk: int,
    seen_at: dt.datetime | None,
) -> bool:
    """この出品について、弾を決められないかどうか。"""
    if card_pk not in cutoffs:
        return False
    cutoff = cutoffs[card_pk]
    if cutoff is None or seen_at is None:
        return True
    # 相手の弾がまだ無かった頃に出ていた出品なら、このカードで確定できる
    return seen_at >= cutoff


def search_keyword_for(card: Card) -> str:
    """カードごとの検索キーワード。cards.search_keywords があればそれを優先する。

    カード番号は入れない。実測では「A01-008 冨岡義勇 パラレル」で30件しか
    出ないのに対し、番号を外すと100件出てくる。出品者の7割は番号を書かないため、
    番号を条件にすると取引の大半が見えなくなる。

    弾は入れない。2弾から名前・レアリティ・パラレル区分だけでは1枚に
    決まらなくなったが、そこは検索ではなく判定側（matching）で見分ける。
    検索語に弾を足すと、弾を書いていない出品（大多数）が丸ごと見えなくなる。
    """
    if card.search_keywords:
        return card.search_keywords
    parts = [card.name or "", DEFAULT_KEYWORD_SUFFIX]
    if card.rarity:
        parts.append(card.rarity)
    if card.is_parallel:
        parts.append("パラレル")
    return " ".join(p for p in parts if p)


def trackable_cards(db: Session, card_ids: list[str] | None = None) -> list[Card]:
    stmt = (
        select(Card)
        .where(Card.is_active.is_(True), Card.card_id.is_not(None), Card.name.is_not(None))
        .order_by(Card.card_id)
    )
    if card_ids:
        stmt = stmt.where(Card.card_id.in_(card_ids))
    return list(db.execute(stmt).scalars().all())


# 表示用に名前へ付けた飾り（「竈門禰豆子（プロモ）」の「（プロモ）」）を除く。
# normalize.strip_display_suffix を参照（同じ不具合が matching.CardCriteria.
# from_card 側にもあり、そちらも2026-10-11に直した）。
def _match_name(card: Card) -> str:
    return normalize.strip_display_suffix(card.name)


def trackable_promo_cards(db: Session) -> list[Card]:
    """カード番号が無いプロモカード（card_id IS NULL, rarity='PR'）。

    通常の trackable_cards() とは意図的に別の巡回経路にする。番号前提の
    判定（matching.evaluate）を一切使わず、matching.evaluate_promo で
    「プロモ」「PR」の自己申告がある出品だけを拾う（2026-10-11）。
    """
    stmt = (
        select(Card)
        .where(
            Card.is_active.is_(True),
            Card.card_id.is_(None),
            Card.rarity == "PR",
            Card.name.is_not(None),
        )
        .order_by(Card.id)
    )
    return list(db.execute(stmt).scalars().all())


# ---------------------------------------------------------------- 1. 販売中の記録


def _bulk_upsert_open_listings(
    db: Session,
    *,
    card: Card,
    entries: list[tuple[FleaListing, matching.MatchResult]],
    now: dt.datetime,
    source_code: str,
    mint_grades: tuple[str, ...] | None = None,
) -> int:
    """戻り値: 新規に登録した件数。

    以前は出品1件ごとに db.execute() していたが、クラウドDB（Neon シンガポール）
    への往復が GitHub Actions の実行環境（アメリカ）からだと1回あたり数百msかかり、
    1カード最大300件×60カードで実行時間が30分のタイムアウトを超えるようになった
    （実測: 60枚中25枚で打ち切り）。カード単位でまとめて1回のSQL文にする。
    """
    if not entries:
        return 0

    # 同じ商品IDが1回の検索結果に重複して出ることは無い想定だが、万一重複すると
    # 1つのINSERT文の中で同じ行を2回更新できずPostgresがエラーになる。
    # 念のため商品IDで一意化してから渡す（後に見つかったほうを採用）。
    rows: dict[str, dict] = {}
    for listing, verdict in entries:
        # 検索結果が最初から SOLD を返してくることがある。これを OPEN で保存すると
        # 販売中として表示され続けるうえ、相場計算（sold のみ対象）からも漏れる。
        # 消えるのを待たずに、ここで売却済みとして確定させる。
        is_sold = listing.is_sold
        rows[listing.item_id] = {
            "source": source_code,
            "external_id": listing.item_id,
            "card_pk": card.id,
            "url": listing.url,
            "title": listing.title,
            "description_excerpt": None,
            "price": listing.price,
            "sold_at": now if is_sold else None,
            # 初めて見た時点で既に売却済みなら、実際に売れた日は分からない。
            # sold_at には発見日時が入るので「未確定」として印を付ける
            # （backfill_sold_dates が商品ページの更新日で上書きする）。
            "sold_at_confirmed": False,
            "image_url": listing.thumbnail_url,
            # 出品日時。販売中の平均から、売れ残りの古い出品を外すのに使う
            "listed_at": listing.open_date,
            "item_condition": listing.condition,
            "condition_grade": conditions.classify(listing.condition, mint_grades),
            "match_score": verdict.score,
            "is_adopted": verdict.is_adopted,
            "exclusion_reason": verdict.exclusion_reason,
            "listing_status": ListingStatus.SOLD if is_sold else ListingStatus.OPEN,
            "raw_status": listing.status,
            "first_seen_at": now,
            "last_seen_at": now,
            "collected_at": now,
            "raw": {"search": listing.raw, "match": verdict.details},
        }

    stmt = insert(SaleListing).values(list(rows.values()))

    # 1つの出品が複数カードの検索にヒットすることがある
    # （例:「炭治郎 しのぶ 2枚セット」は A01-001 と A01-009 の両方で出てくる）。
    # sale_listings は (source, external_id) が一意なので、後から走査したカードで
    # 上書きしてしまうと、先に正しく紐づいていたカードから商品が消える。
    # そこで「判定スコアが高いカードが勝つ」ようにする。
    is_better = stmt.excluded.match_score > func.coalesce(SaleListing.match_score, -10000)
    # is_sold は行ごとに違う値なので、複数行INSERTでは excluded 側の値を
    # 行単位で参照する（Pythonの定数 literal(is_sold) は1件用だったので使えない）。
    is_sold_excluded = stmt.excluded.listing_status == ListingStatus.SOLD

    stmt = stmt.on_conflict_do_update(
        index_elements=[SaleListing.source, SaleListing.external_id],
        set_={
            # 出品そのものの事実（カードに依存しない）は毎回更新する
            "url": stmt.excluded.url,
            "title": stmt.excluded.title,
            "price": stmt.excluded.price,  # 値下げがあるので毎回反映
            "image_url": stmt.excluded.image_url,
            "item_condition": stmt.excluded.item_condition,
            "condition_grade": stmt.excluded.condition_grade,
            "raw_status": stmt.excluded.raw_status,
            # 出品日時は、値が取れたときだけ更新する（取れなかった日に消さない）
            "listed_at": func.coalesce(stmt.excluded.listed_at, SaleListing.listed_at),
            "last_seen_at": stmt.excluded.last_seen_at,
            "collected_at": stmt.excluded.collected_at,
            # カードとの紐づけと判定結果は、スコアが上回ったときだけ差し替える
            "card_pk": case((is_better, stmt.excluded.card_pk), else_=SaleListing.card_pk),
            "match_score": case(
                (is_better, stmt.excluded.match_score), else_=SaleListing.match_score
            ),
            "is_adopted": case(
                (is_better, stmt.excluded.is_adopted), else_=SaleListing.is_adopted
            ),
            "exclusion_reason": case(
                (is_better, stmt.excluded.exclusion_reason), else_=SaleListing.exclusion_reason
            ),
            "raw": case((is_better, stmt.excluded.raw), else_=SaleListing.raw),
            # 初回発見日は上書きしない
            "first_seen_at": func.coalesce(
                SaleListing.first_seen_at, stmt.excluded.first_seen_at
            ),
            # 一度 sold と確定したものを open に戻さない
            "listing_status": case(
                (SaleListing.listing_status == ListingStatus.SOLD, ListingStatus.SOLD),
                else_=stmt.excluded.listing_status,
            ),
            # 販売中→売却済みに変わったときだけ入れる。確定済みの日時は上書きしない
            "sold_at": func.coalesce(SaleListing.sold_at, stmt.excluded.sold_at),
            # 昨日まで「販売中」だったものが今日「売却済み」で返ってきたなら、
            # 前回の走査から今日までの間に売れたことになる（毎日走らせているので誤差1日）。
            # これは推定ではなく観測なので確定扱いにする。
            "sold_at_confirmed": case(
                (SaleListing.sold_at_confirmed.is_(True), True),
                (
                    and_(
                        SaleListing.listing_status == ListingStatus.OPEN,
                        is_sold_excluded,
                    ),
                    True,
                ),
                else_=SaleListing.sold_at_confirmed,
            ),
        },
    )
    # xmax = 0 なら INSERT、それ以外は UPDATE
    from sqlalchemy import text

    result = db.execute(stmt.returning(text("(xmax = 0) AS inserted")))
    return sum(1 for row in result if row[0])


def scan_card(
    db: Session,
    card: Card,
    collector: YahooFleaCollector,
    *,
    config: MatchingConfig,
    max_pages: int,
    now: dt.datetime,
    source_code: str = SaleSource.YAHOO_FLEA,
    mint_grades: tuple[str, ...] | None = None,
    other_names: tuple[str, ...] | None = None,
    sibling_reference: sibling_price.Reference | None = None,
    series_reference: series_price.Reference | None = None,
    ambiguous: bool = False,
) -> ScanResult:
    result = ScanResult(cards_processed=1)
    keyword = search_keyword_for(card)

    try:
        listings = collector.search_all(keyword, max_pages=max_pages)
    except (YahooFleaError, CrawlError) as exc:
        # 1枚の失敗で全体を止めない（設計書 9章）
        logger.warning("検索に失敗しました card=%s: %s", card.card_id, exc)
        result.failed_cards.append(card.card_id or "")
        return result

    # 弾が紛らわしいカードは、弾を付けた検索も足す。
    #
    # 検索は1カード300件で打ち切っている。「竈門炭治郎 SR」のような検索では
    # 1弾の出品が先に大量に並び、「2弾」と書いた出品が300件の外に押し出されて
    # そもそも見えていなかった（A02-012〜017 は 300件ヒットして採用0件）。
    # 弾を付けて検索すれば、弾が書いてある出品に直接たどり着ける。
    # 見つけた出品は通常どおり文字で判定するので、弾の取り違えは起きない。
    if ambiguous and card.series:
        extra_keyword = f"{keyword} {card.series}"
        try:
            extra = collector.search_all(extra_keyword, max_pages=max_pages)
        except (YahooFleaError, CrawlError) as exc:
            # 弾を書いた出品がまだ1件も無いと、検索は404を返す。
            # 本来の検索の結果は失わないように、ここだけ飛ばす
            logger.info("弾つきの検索で見つからず card=%s: %s", card.card_id, exc)
            extra = []
        known = {x.item_id for x in listings}
        added = [x for x in extra if x.item_id not in known]
        if added:
            logger.info("弾つきの検索で %d件を追加 card=%s", len(added), card.card_id)
        listings = [*listings, *added]

    result.listings_found = len(listings)
    if not listings:
        result.cards_without_hits.append(card.card_id or "")
        return result

    # 他カードのキャラ名を渡して、複数まとめ売りを見分けられるようにする。
    # ambiguous は「同じ名前・レアリティのカードが他の弾にもある」。
    # いま見つけた出品はどれも今日の出品なので、日付では弾を決められない
    # （日付で助かるのは、相手の弾が出る前から保存してある出品だけ）。
    criteria = matching.CardCriteria.from_card(
        card, other_names=other_names or (), ambiguous=ambiguous
    )
    entries: list[tuple[FleaListing, matching.MatchResult]] = []
    for listing in listings:
        verdict = matching.evaluate(
            criteria,
            title=listing.title,
            weights=config.weights,
            threshold=config.threshold,
            rarity_mismatch_excludes=config.rarity_mismatch_excludes,
        )
        # パラレルなのに「パラレル」と書いていない出品を、値段で見分ける
        verdict = sibling_price.apply(
            verdict, listing.price, sibling_reference, sold=listing.is_sold
        )
        # 番号は合っているのに弾の文字が無い出品を、対になる弾の値段で見直す
        verdict = series_price.apply(verdict, listing.price, series_reference)
        entries.append((listing, verdict))
        if verdict.is_adopted:
            result.adopted += 1
        else:
            result.excluded += 1

    inserted_count = _bulk_upsert_open_listings(
        db,
        card=card,
        entries=entries,
        now=now,
        source_code=source_code,
        mint_grades=mint_grades,
    )
    result.inserted = inserted_count
    result.updated = len(entries) - inserted_count

    return result


def scan_all(
    db: Session,
    collector: YahooFleaCollector,
    *,
    card_ids: list[str] | None = None,
    max_pages: int | None = None,
    source_code: str = SaleSource.YAHOO_FLEA,
    high_rarity_only: bool = False,
) -> ScanResult:
    config = MatchingConfig.from_db(db)
    pages = max_pages or int(settings_store.get_setting(db, "tracking.max_pages", 3))
    # 美品の線引きは設定から読む。走査のたびに付け直すので、
    # 設定を変えれば翌日の実行で全出品の分類が更新される。
    mint_grades = tuple(
        settings_store.get_setting(
            db, "condition.mint_grades", list(conditions.DEFAULT_MINT_GRADES)
        )
    )
    now = dt.datetime.now(dt.timezone.utc)

    # 収録カードのキャラ名を全部渡しておく。商品名に他キャラの名前が
    # 2つ以上並んでいれば、セットとも枚数とも書いていなくても
    # まとめ売りとみなして除外できる（実データで
    # 「UR 炭治郎 禰豆子 伊之助 善逸 義勇 しのぶ」が1枚として採用されていた）。
    all_names = tuple(
        {c.name for c in trackable_cards(db) if c.name}
    )
    # カード → 対になるもう一方（通常版⇄パラレル）の相場。走査の最初に1回だけ出す
    sibling_refs = sibling_price.sibling_references(db, source_code, now)
    # カード → 弾違いの相手カードの相場。番号は合っているが弾の文字が無い
    # 出品を、値段で見直すのに使う
    series_refs = series_price.series_references(db, source_code, now)

    # 弾の取り違えが起きるカード。今日の出品は日付で助けられないので、
    # ここに載っているカードは「番号か弾が書いてある出品」だけを採る
    cutoffs = ambiguity_cutoffs(db)
    if cutoffs:
        logger.info(
            "同じ名前・レアリティのカードが他の弾にもある: %d枚"
            "（番号か弾が書いていない出品は、どちらにも入れません）",
            len(cutoffs),
        )

    cards = trackable_cards(db, card_ids)
    if high_rarity_only:
        # R・C は成約データがほとんど無く（60枚中36枚）、店の参考価格に任せる。
        # 巡回対象を SR・UR だけに絞り、毎日の巡回時間を減らす。
        # PR（カード番号ありのプロモ。例: P01-001）は枚数が少なく毎晩回しても
        # 負担にならないため、絞り込みの対象外にして毎晩拾う
        # （2026-10-19、P01-001の相場が8日間更新されていなかった件への対応）。
        cards = [
            c
            for c in cards
            if c.rarity in matching.HIGH_CONFIDENCE_RARITIES or c.rarity == "PR"
        ]

    total = ScanResult()
    for card in cards:
        card_result = scan_card(
            db,
            card,
            collector,
            config=config,
            max_pages=pages,
            now=now,
            source_code=source_code,
            mint_grades=mint_grades,
            other_names=all_names,
            sibling_reference=sibling_refs.get(card.id),
            series_reference=series_refs.get(card.id),
            ambiguous=is_ambiguous(cutoffs, card.id, now),
        )
        total.merge(card_result)
        # 途中で失敗しても、ここまでの取得結果を失わないようカード単位で確定させる
        db.commit()
        logger.info(
            "%s: %d件（採用 %d / 除外 %d）",
            card.card_id,
            card_result.listings_found,
            card_result.adopted,
            card_result.excluded,
        )
    return total


def scan_promo_card(
    db: Session,
    card: Card,
    collector: YahooFleaCollector,
    *,
    max_pages: int,
    now: dt.datetime,
    source_code: str = SaleSource.YAHOO_FLEA,
    mint_grades: tuple[str, ...] | None = None,
    dry_run: bool = False,
) -> ScanResult:
    """カード番号が無いプロモカードの巡回。matching.evaluate_promo で判定する。

    番号・弾・パラレル兄弟関係を前提にした sibling_price / series_price は
    このカードには存在しない概念なので使わない。_bulk_upsert_open_listings
    （保存部分）は scan_card と共用する。

    dry_run=True のときは保存せず、何件採用されるかだけ数える
    （新しい判定ルールなので、既存のrejudgeと同じく先に数えてから本番反映する）。
    """
    result = ScanResult(cards_processed=1)
    keyword = search_keyword_for(card)

    try:
        listings = collector.search_all(keyword, max_pages=max_pages)
    except (YahooFleaError, CrawlError) as exc:
        logger.warning("検索に失敗しました card(プロモ)=%s: %s", card.name, exc)
        result.failed_cards.append(card.name or "")
        return result

    result.listings_found = len(listings)
    if not listings:
        result.cards_without_hits.append(card.name or "")
        return result

    match_name = _match_name(card)
    entries: list[tuple[FleaListing, matching.MatchResult]] = []
    for listing in listings:
        verdict = matching.evaluate_promo(
            title=listing.title, card_name=match_name, card_label=card.name
        )
        # 同じ名前の別のプロモの出品は、こちらには保存しない（そちらの巡回で保存する）。
        # こちらに保存すると、出品の持ち主が先に保存したカードに固定されて
        # （_bulk_upsert_open_listings はカードをまたいで上書きしない）、
        # 本来のカードへ移らなくなる
        if verdict.exclusion_reason == matching.OTHER_PROMO_REASON:
            continue
        entries.append((listing, verdict))
        if verdict.is_adopted:
            result.adopted += 1
        else:
            result.excluded += 1

    if dry_run:
        return result

    inserted_count = _bulk_upsert_open_listings(
        db,
        card=card,
        entries=entries,
        now=now,
        source_code=source_code,
        mint_grades=mint_grades,
    )
    result.inserted = inserted_count
    result.updated = len(entries) - inserted_count

    return result


def scan_all_promo(
    db: Session,
    collector: YahooFleaCollector,
    *,
    max_pages: int | None = None,
    source_code: str = SaleSource.YAHOO_FLEA,
    dry_run: bool = False,
) -> ScanResult:
    """trackable_promo_cards() を全部、scan_promo_card で巡回する。"""
    pages = max_pages or int(settings_store.get_setting(db, "tracking.max_pages", 3))
    mint_grades = tuple(
        settings_store.get_setting(
            db, "condition.mint_grades", list(conditions.DEFAULT_MINT_GRADES)
        )
    )
    now = dt.datetime.now(dt.timezone.utc)

    total = ScanResult()
    for card in trackable_promo_cards(db):
        card_result = scan_promo_card(
            db, card, collector, max_pages=pages, now=now,
            source_code=source_code, mint_grades=mint_grades, dry_run=dry_run,
        )
        total.merge(card_result)
        if not dry_run:
            db.commit()
        logger.info(
            "%s(プロモ): %d件（採用 %d / 除外 %d）",
            card.name,
            card_result.listings_found,
            card_result.adopted,
            card_result.excluded,
        )
    return total


# ---------------------------------------------------------------- 2. 消えた出品の確認


def stale_listings(
    db: Session,
    *,
    source_code: str,
    stale_hours: int,
    limit: int,
    now: dt.datetime,
) -> list[SaleListing]:
    """最後に検索で見えてから一定時間経った「販売中」の出品。"""
    cutoff = now - dt.timedelta(hours=stale_hours)
    stmt = (
        select(SaleListing)
        .where(
            SaleListing.source == source_code,
            SaleListing.listing_status == ListingStatus.OPEN,
            or_(SaleListing.last_seen_at.is_(None), SaleListing.last_seen_at < cutoff),
        )
        .order_by(SaleListing.last_seen_at.asc().nulls_first())
        .limit(limit)
    )
    return list(db.execute(stmt).scalars().all())


def resolve_stale(
    db: Session,
    collector: YahooFleaCollector,
    *,
    source_code: str = SaleSource.YAHOO_FLEA,
    stale_hours: int | None = None,
    batch_size: int | None = None,
) -> ResolveResult:
    """消えた出品を個別ページで確認し、売却済みかどうかを確定させる。"""
    # 走査で見つかった出品は last_seen_at が更新されるので、閾値は実行間隔より
    # 十分小さくしておく（大きすぎると、消えた出品の確認が翌日以降にずれ込む）
    hours = stale_hours or int(settings_store.get_setting(db, "tracking.stale_hours", 6))
    limit = batch_size or int(settings_store.get_setting(db, "tracking.resolve_batch_size", 120))
    now = dt.datetime.now(dt.timezone.utc)

    result = ResolveResult()
    targets = stale_listings(
        db, source_code=source_code, stale_hours=hours, limit=limit, now=now
    )
    logger.info("確認対象の出品: %d 件", len(targets))

    for listing in targets:
        # 1件ごとに保存する。ここは商品ページを1件ずつ見に行くので、
        # まとめて最後に保存すると数分間ずっと処理の途中になり、
        # Neon に「放置された接続」とみなされて切られる
        # （実際に idle-in-transaction timeout で日次更新が落ちた）。
        db.commit()
        result.checked += 1
        try:
            detail = collector.fetch_item(listing.external_id)
        except Exception as exc:  # noqa: BLE001 - 1件の失敗で止めない
            result.errors += 1
            logger.warning("商品ページの取得に失敗 item=%s: %s", listing.external_id, exc)
            continue

        if detail is None:
            # ページごと消えている＝取り消し等。売れたとは断定できない。
            listing.listing_status = ListingStatus.WITHDRAWN
            listing.resolved_at = now
            result.withdrawn += 1
            continue

        listing.raw_status = detail.status
        if detail.is_sold:
            listing.listing_status = ListingStatus.SOLD
            listing.resolved_at = now
            if detail.price:
                listing.price = detail.price
            # 売却日時は最終更新日時で近似する（正確な成約時刻は公開されていない）
            listing.sold_at = detail.update_date or now
            # 商品ページの更新日が取れたなら本物。取れなければ今の時刻＝推定のまま
            listing.sold_at_confirmed = detail.update_date is not None
            result.sold += 1
        elif detail.is_open:
            # まだ売れていない（検索に出てこなかっただけ）
            listing.last_seen_at = now
            result.still_open += 1
        else:
            result.unknown_statuses.append(f"{listing.external_id}:{detail.status}")
            listing.last_seen_at = now

    db.commit()
    return result


# ---------------------------------------------------------------- 3. 成約日の埋め直し


@dataclasses.dataclass
class BackfillResult:
    targets: int = 0
    checked: int = 0
    fixed: int = 0
    gone: int = 0
    unresolved: int = 0
    errors: int = 0


def backfill_sold_dates(
    collector: YahooFleaCollector,
    *,
    source_code: str = SaleSource.YAHOO_FLEA,
    limit: int = 400,
) -> BackfillResult:
    """発見日時で埋まっている成約日を、商品ページの更新日で置き換える。

    検索結果で最初から「売却済み」だった出品には、実際に売れた日が入っていない
    （見つけた日時が入っている）。運用開始時に過去の成約をまとめて拾うため、
    それらが全部同じ日付になり、期間を区切った集計ができなかった。

    商品ページ /item/<id> は robots.txt で許可されているので、そこから
    最終更新日を取って本物の成約日に直す。1回流せば済む後始末処理で、
    以降に増える分は「販売中→売却済み」の観測で確定するため対象にならない。

    DBへは「対象を読む」「結果をまとめて書く」の2回しか繋がない。商品ページを
    1件ずつ見に行く巡回（既定3秒間隔、500件で実測25分前後）の間はDBに一切
    繋がない。以前はDB接続を開きっぱなしでこの巡回を回しており、
    （1）待ち時間までまるごとNeonの起動時間として課金され、
    （2）まとめてコミットすると数分間ずっと処理の途中になり、Neonに接続を
    切られる（20件おきのコミットでも実際に切られたことがある。2026-09-28）
    という2つの問題があった。巡回結果はメモリに貯めておき、終わってから
    新しい接続でまとめて書くことで両方解決する（2026-10-28）。
    """
    with session_scope() as db:
        stmt = (
            select(SaleListing.id, SaleListing.external_id)
            .where(
                SaleListing.source == source_code,
                SaleListing.listing_status == ListingStatus.SOLD,
                SaleListing.sold_at_confirmed.is_(False),
            )
            .order_by(SaleListing.id)
            .limit(limit)
        )
        targets = db.execute(stmt).all()

    result = BackfillResult(targets=len(targets))
    logger.info("成約日を埋め直す対象: %d 件", len(targets))

    fixes: list[dict] = []

    for listing_id, external_id in targets:
        result.checked += 1
        try:
            detail = collector.fetch_item(external_id)
        except Exception as exc:  # noqa: BLE001 - 1件の失敗で止めない
            result.errors += 1
            logger.warning("商品ページの取得に失敗 item=%s: %s", external_id, exc)
            continue

        if detail is None:
            # ページごと消えている。もう本物の日付は取れないので、
            # 推定のままだと期間集計に入れられない。印だけ残して次へ。
            result.gone += 1
            continue

        if detail.update_date is not None:
            fixes.append(
                {
                    "id": listing_id,
                    "sold_at": detail.update_date,
                    "sold_at_confirmed": True,
                    "raw_status": detail.status,
                }
            )
            result.fixed += 1
        else:
            result.unresolved += 1

        if result.checked % 20 == 0:
            logger.info("  %d / %d 件（確定 %d）", result.checked, len(targets), result.fixed)

    if fixes:
        # id（主キー）を含む辞書のリストをそのまま渡すと、SQLAlchemy 2.0 の
        # ORM一括UPDATEとして1回のラウンドトリップでまとめて更新される。
        with session_scope() as db:
            db.execute(update(SaleListing), fixes)

    logger.info(
        "成約日の埋め直し: 確定 %d / ページ消失 %d / 日付なし %d / 失敗 %d",
        result.fixed,
        result.gone,
        result.unresolved,
        result.errors,
    )
    return result
