"""SILENT_DEFAULTで採用した出品を、商品説明を取りに行って検証する。

背景
----
card_signatures.SILENT_DEFAULT（今はA01-002だけ）は、タイトルに番号も
弾表記も技名も無い出品を1弾とみなす安全策。しかし実際には、タイトルに
何も書かず2弾の出品が紛れ込むケースが複数回見つかった
（2026-10-01、2026-10-04）。

resolve_by_description.py は同じ発想を「弾が決まらない64組すべて」に
試して2026-09-25に見送られた。他の組には技名の登録が無く「n弾」という
文字だけを頼りにしていたため、出品者の使い回しテンプレ文（発送方法など）
に紛れて44%が誤判定だった。

このジョブは card_signatures.SILENT_DEFAULT に登録されているカード
（技名という固有名詞の手がかりがある組）だけに絞る。技名はテンプレ文に
紛れる心配がほぼ無いため、resolve_by_description.py より信頼できる。

やること
--------
SILENT_DEFAULTで採用済み・まだ説明文を確認していない出品を対象に、
商品個別ページ（/item/<id>、robots.txtで許可）を取りに行き、
商品説明も含めて matching.evaluate() を再実行する。

matching.evaluate() は最初からタイトルと説明文をまとめて見る作りなので、
新しい判定ロジックは無い。見る範囲を広げるだけ。

結果の扱い
----------
- それでも1弾のまま（技名が無い、または自分の技名がある）
  → 採用のまま。raw.description_check に確認済みの印を残す（毎日の
    再実行で同じ出品を何度も取りに行かないため）。
- 相手の技名が見つかった（例: 「碧羅の天」）
  → 除外する。manual_exclude.py と同じ形で raw.manual_exclude に理由を
    書く。rejudge_listings.py は raw.manual_exclude があるものを丸ごと
    スキップする実装なので、毎晩のrejudgeで（説明文を見ない）タイトルだけの
    判定に巻き戻されない。

    python -m app.jobs.verify_silent_default --apply
"""

from __future__ import annotations

import argparse
import collections
import datetime as dt
import logging

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.collectors.http import PoliteClient
from app.collectors.yahoo_flea import YahooFleaCollector
from app.config import settings
from app.db import session_scope
from app.models import Card, SaleListing, SaleSource
from app.services import card_signatures, matching, sales_ingest

logger = logging.getLogger(__name__)

FETCH_INTERVAL = 1.0
DEFAULT_LIMIT = 300


def run(db: Session, limit: int, apply: bool) -> dict[str, int]:
    config = sales_ingest.MatchingConfig.from_db(db)
    target_card_ids = sorted(card_signatures.SILENT_DEFAULT)
    cards_by_id = {
        c.card_id: c
        for c in db.execute(
            select(Card).where(Card.card_id.in_(target_card_ids))
        ).scalars()
    }
    all_names = tuple(
        {c.name for c in db.execute(select(Card).where(Card.is_active.is_(True))).scalars() if c.name}
    )

    targets = list(
        db.execute(
            select(SaleListing)
            .where(
                SaleListing.source == SaleSource.YAHOO_FLEA,
                SaleListing.is_adopted.is_(True),
                SaleListing.card_pk.in_([c.id for c in cards_by_id.values()]),
            )
            .order_by(SaleListing.id.desc())
        ).scalars()
    )
    targets = [
        listing
        for listing in targets
        if (listing.raw or {}).get("match", {}).get("silent_default") is True
        and "description_check" not in (listing.raw or {})
        and "manual_exclude" not in (listing.raw or {})
        # 管理画面（/admin/review）で「これで合ってる」と人が確認済みのものは
        # 二重に取りに行かない
        and not (listing.raw or {}).get("admin_review", {}).get("confirmed")
    ][:limit]
    logger.info("確認する出品（SILENT_DEFAULT採用・未確認）: %d件", len(targets))

    by_pk = {c.id: c for c in cards_by_id.values()}
    stats: collections.Counter[str] = collections.Counter()
    excluded_examples: list[str] = []
    now = dt.datetime.now(dt.timezone.utc).isoformat()

    collector = YahooFleaCollector(client=PoliteClient(min_interval_sec=FETCH_INTERVAL))
    try:
        for listing in targets:
            # 1件ずつページを取りに行くので、まとめて最後にcommitすると
            # 長時間つなぎっぱなしになり、Neonに切られる
            # （listing_tracker.resolve_stale と同じ理由の対策）。
            db.commit()
            card = by_pk[listing.card_pk]

            try:
                detail = collector.fetch_item(listing.external_id)
            except Exception as exc:  # noqa: BLE001
                stats["ページが取れない（次回また試す）"] += 1
                logger.debug("説明文を取れません %s: %s", listing.external_id, exc)
                continue
            if detail is None:
                stats["ページが消えている（次回また試す）"] += 1
                continue

            description = detail.description or ""
            if apply:
                listing.description_excerpt = description

            criteria = matching.CardCriteria.from_card(card, other_names=all_names, ambiguous=True)
            judged = matching.evaluate(
                criteria,
                title=listing.title,
                description=description,
                weights=config.weights,
                threshold=config.threshold,
                rarity_mismatch_excludes=config.rarity_mismatch_excludes,
            )

            if judged.is_adopted:
                stats[f"確認OK（{judged.details.get('signature') or '無信号のまま'}）"] += 1
                if apply:
                    raw = dict(listing.raw or {})
                    raw["description_check"] = {
                        "checked_at": now,
                        "result": "kept",
                        "signature": judged.details.get("signature"),
                    }
                    listing.raw = raw
                continue

            stats[f"説明文で除外（{judged.exclusion_reason}）"] += 1
            excluded_examples.append(
                f"{card.card_id} {listing.price}円 {(listing.title or '')[:40]} "
                f"| 説明文: {description[:60]}"
            )
            if apply:
                raw = dict(listing.raw or {})
                raw["manual_exclude"] = {
                    "note": (
                        f"説明文を確認した結果、{judged.exclusion_reason}により除外"
                        f"（verify_silent_default、自動）"
                    ),
                    "source": "verify_silent_default",
                    "checked_at": now,
                }
                listing.raw = raw
                listing.is_adopted = False
                listing.exclusion_reason = judged.exclusion_reason
                listing.match_score = judged.score
    finally:
        collector.close()

    for key, value in stats.most_common():
        logger.info("  %s: %d件", key, value)
    if excluded_examples:
        logger.info("")
        logger.info("説明文で除外した例:")
        for line in excluded_examples[:30]:
            logger.info("  %s", line)
    if not apply:
        logger.info("")
        logger.info("確認だけで終わります。反映するには --apply を付けてください")
    return dict(stats)


def main() -> None:
    parser = argparse.ArgumentParser(description="SILENT_DEFAULT採用を商品説明で検証する")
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
