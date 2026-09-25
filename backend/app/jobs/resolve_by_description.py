"""弾が決められなかった出品を、商品ページの説明文で見分ける。

タイトルだけでは決まらなかったもの（exclusion_reason が ambiguous_series）
のうち、タイトルに番号も「n弾」も技名も無いものだけを相手にする
（それ以外はタイトルだけで既に決まっているか、決まらない理由が別にある）。

なぜ説明文か
------------
検索結果のタイトルしか見ていないが、出品者はタイトルに書かなかった
「初版」「1弾」を本文（説明文）に書いていることがある
（ユーザー報告、2026-09-25。手動検索で見つけた実例のスクショ提示）。

商品個別ページ /item/<id> は robots.txt で許可されている
（listing_tracker.py の resolve_stale と同じ経路）。

新しい判定ロジックは無い
------------------------
matching.evaluate() は最初から title と description をまとめて1つの
文字列として見る作り（normalize.normalize_for_search(f"{title} {description}")）。
なので「初版」「n弾」「技名」など、タイトルで既に検証済みの信号がそのまま
説明文にも働く。新しい当て推量ではなく、見る範囲を広げるだけ。

それでも measure_image_match と同じく、まず --apply 無しで流して
「何件動くか」「矛盾は無いか（説明文が番号と違う弾を指していないか）」を
見てから本番に入れる（CLAUDE.md ルール3）。

■ 結果: 見送り（2026-09-25、100件で確認）
使わないほうがいい。
  - 矛盾が多すぎる: 説明文を取れた25件中11件（44%）で、1弾のカードなのに
    説明文が「2弾」を含んでいた。出品者が複数出品にまたがるテンプレ文
    （発送方法・まとめ買い案内など）を使い回していて、そのカード自体の
    弾を指しているとは限らないため
  - 拾えた件数も1件だけ（しかもその1件の説明文は「即購入可能」で、
    弾の裏付けにはなっていない。価格による series_price の効果の可能性）
  - ページ取得の失敗も70%と高い
このコードと workflow は消さずに残すが、本番には入れない
（--apply を付けて実行しない）。
"""

from __future__ import annotations

import argparse
import collections
import logging

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.collectors.http import PoliteClient
from app.collectors.yahoo_flea import YahooFleaCollector
from app.config import settings
from app.db import session_scope
from app.models import Card, SaleListing
from app.services import matching, normalize, series_price, sibling_price
from app.services.sales_ingest import MatchingConfig

logger = logging.getLogger(__name__)

REASON = "ambiguous_series"

FETCH_INTERVAL = 1.0
DEFAULT_LIMIT = 300


def _rivals(cards: list[Card]) -> dict[int, list[int]]:
    groups: dict[tuple[str, str | None, bool], list[Card]] = collections.defaultdict(list)
    for card in cards:
        if card.name:
            groups[(normalize.compact(card.name), card.rarity, bool(card.is_parallel))].append(card)
    out: dict[int, list[int]] = {}
    for group in groups.values():
        if len(group) < 2:
            continue
        for card in group:
            out[card.id] = [o.id for o in group if o.id != card.id]
    return out


def _has_no_signal(title: str) -> bool:
    """タイトルに番号も弾も技名も無いか（本当に手がかりゼロの出品だけを狙う）。"""
    normalized = normalize.normalize_for_search(title)
    if normalize.extract_card_ids(normalized):
        return False
    if normalize.extract_series(normalized):
        return False
    return True


def run(db: Session, limit: int, apply: bool) -> dict[str, int]:
    config = MatchingConfig.from_db(db)
    cards = list(db.execute(select(Card).where(Card.is_active.is_(True))).scalars())
    by_pk = {c.id: c for c in cards}
    all_names = tuple({c.name for c in cards if c.name})
    sibling_refs = sibling_price.sibling_references(db, "yahoo_flea")
    series_refs = series_price.series_references(db, "yahoo_flea")
    rivals = _rivals(cards)

    all_targets = list(
        db.execute(
            select(SaleListing)
            .where(SaleListing.exclusion_reason == REASON)
            .order_by(SaleListing.id.desc())
        ).scalars()
    )
    targets = [
        listing
        for listing in all_targets
        if (card := by_pk.get(listing.card_pk)) is not None
        and card.id in rivals
        and _has_no_signal(listing.title or "")
    ][:limit]
    logger.info("説明文を見に行く対象（タイトルに手がかりゼロ）: %d件", len(targets))

    stats = collections.Counter()
    contradictions: list[str] = []
    resolved: list[str] = []

    collector = YahooFleaCollector(client=PoliteClient(min_interval_sec=FETCH_INTERVAL))
    try:
        for listing in targets:
            # 商品ページを1件ずつ見に行くので、まとめて最後にcommitすると
            # 数分間ずっと処理の途中になり、Neonに「放置された接続」とみなされて
            # 切られる（listing_tracker.resolve_stale と同じ理由の対策）。
            db.commit()
            card = by_pk[listing.card_pk]

            description = listing.description_excerpt
            if description is None:
                try:
                    detail = collector.fetch_item(listing.external_id)
                except Exception as exc:  # noqa: BLE001
                    stats["ページが取れない"] += 1
                    logger.debug("説明文を取れません %s: %s", listing.external_id, exc)
                    continue
                if detail is None:
                    stats["ページが消えている"] += 1
                    continue
                description = detail.description or ""
                stats["説明文を取った"] += 1
                if apply:
                    listing.description_excerpt = description
            else:
                stats["保存済みの説明文を使った"] += 1

            if not description:
                stats["説明文が空"] += 1
                continue

            criteria = matching.CardCriteria.from_card(card, other_names=all_names, ambiguous=True)
            judged = matching.evaluate(
                criteria,
                title=listing.title,
                description=description,
                weights=config.weights,
                threshold=config.threshold,
                rarity_mismatch_excludes=config.rarity_mismatch_excludes,
            )
            judged = sibling_price.apply(
                judged,
                listing.price,
                sibling_refs.get(card.id),
                sold=listing.listing_status == "sold",
            )
            judged = series_price.apply(judged, listing.price, series_refs.get(card.id))

            # 矛盾チェック: 説明文が相手の弾を指していないか
            # （own_move は立たず、rival 側の技名だけ見つかった等）
            explicit_series = normalize.extract_explicit_series(
                f"{listing.title or ''} {description}"
            )
            if card.series and explicit_series and card.series not in explicit_series:
                contradictions.append(
                    f"{card.card_id}: 説明文が弾{sorted(explicit_series)}を指す "
                    f"{listing.price}円 {(listing.title or '')[:40]}"
                )

            if not judged.is_adopted:
                stats[f"それでも決まらない（{judged.exclusion_reason}）"] += 1
                continue

            stats["説明文で決まった"] += 1
            resolved.append(
                f"{card.card_id} {listing.price}円 {(listing.title or '')[:46]} "
                f"| 説明文: {description[:60]}"
            )
            if apply:
                listing.is_adopted = True
                listing.exclusion_reason = None
                listing.match_score = judged.score
                listing.raw = {
                    **(listing.raw or {}),
                    "description_match": {"score": judged.score},
                }
    finally:
        collector.close()

    for key, value in stats.most_common():
        logger.info("  %s: %d件", key, value)
    logger.info("")
    for line in resolved[:30]:
        logger.info("  説明文で決まった例: %s", line)
    logger.info("")
    logger.info("矛盾（説明文が別の弾を指す出品）: %d件", len(contradictions))
    for line in contradictions[:30]:
        logger.info("  矛盾の例: %s", line)
    if not apply:
        logger.info("")
        logger.info("確認だけで終わります。反映するには --apply を付けてください")
    return dict(stats)


def main() -> None:
    parser = argparse.ArgumentParser(description="弾が決められない出品を説明文で見分ける")
    parser.add_argument("--limit", type=int, default=DEFAULT_LIMIT, help="1回に見る上限")
    parser.add_argument("--apply", action="store_true", help="実際に反映する")
    args = parser.parse_args()

    logging.basicConfig(
        level=settings.log_level, format="%(asctime)s %(levelname)-5s [%(name)s] %(message)s"
    )
    with session_scope() as db:
        run(db, limit=args.limit, apply=args.apply)
        if not args.apply:
            db.rollback()


if __name__ == "__main__":
    main()
