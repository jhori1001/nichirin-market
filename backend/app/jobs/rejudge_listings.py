"""保存済みの出品を、いまの判定ルールで付け直す。

    python -m app.jobs.rejudge_listings            # 付け直して保存
    python -m app.jobs.rejudge_listings --dry-run  # 数えるだけ

判定ルールを変えても、毎日の走査で拾い直される出品しか新しい判定にならない。
検索結果から消えた売却済みは古い判定のまま残り、相場に効き続ける。
ルールを変えたあとに1回流して、保存済みの全件を揃えるための道具。

ネットワークには一切つながない。保存済みのタイトルを見るだけ。
"""

from __future__ import annotations

import argparse
import logging

from sqlalchemy import select

from app.db import session_scope
from app.models import Card, SaleListing
from app.services import listing_tracker, matching, sibling_price
from app.services.sales_ingest import MatchingConfig

logger = logging.getLogger(__name__)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--dry-run", action="store_true", help="保存せずに数えるだけ")
    args = parser.parse_args()

    logging.basicConfig(
        level=logging.INFO, format="%(asctime)s %(levelname)-5s [%(name)s] %(message)s"
    )

    with session_scope() as db:
        config = MatchingConfig.from_db(db)
        cards = {c.id: c for c in db.scalars(select(Card)).all()}
        # 他のカード名は全カードぶんを渡す（複数枚売りの判定に使う）
        all_names = tuple({c.name for c in cards.values() if c.name})

        # パラレルの相場は、付け直しで変わる前の採用状況から出す（途中で揺れないように）
        parallel_refs = sibling_price.parallel_references(db, "yahoo_flea")
        for pk, ref in sorted(parallel_refs.items()):
            logger.info(
                "  パラレルの相場 %s: 販売中 %s円 / 売れた %s円",
                cards[pk].card_id if pk in cards else pk,
                ref.asking,
                ref.sold,
            )

        # 弾の取り違えが起きるカードと、その境目
        cutoffs = listing_tracker.ambiguity_cutoffs(db)
        for pk, cutoff in sorted(cutoffs.items()):
            logger.info(
                "  弾が紛らわしい %s（%s）: %s より前の出品なら確定できる",
                cards[pk].card_id if pk in cards else pk,
                cards[pk].name if pk in cards else "?",
                cutoff.date() if cutoff else "（いつでも決められない）",
            )
        # 見分ける相手のカードと、比べるための指紋。ネットワークには繋がないので、
        # 出品側は sale_listings.image_phash に既に保存されているものしか使えない
        # （走査のときに一度取れていれば入っている）。
        siblings = listing_tracker.ambiguous_siblings(db) if cutoffs else {}
        phash_by_id = {c.id: c.image_phash for c in cards.values()}
        ambiguous_listings = 0
        image_resolved = 0

        listings = db.scalars(select(SaleListing)).all()
        changed = 0
        to_excluded = 0
        to_adopted = 0
        reasons: dict[str, int] = {}
        flipped_in: list[str] = []
        flipped_out: list[str] = []

        for listing in listings:
            card = cards.get(listing.card_pk)
            if card is None:
                continue

            # 弾の取り違え。相手の弾がまだ無かった頃から出ていた出品なら、
            # このカードで確定できるので、これまでどおり採用したままにする。
            ambiguous = listing_tracker.is_ambiguous(
                cutoffs, listing.card_pk, listing.first_seen_at
            )
            if ambiguous:
                ambiguous_listings += 1
            criteria = matching.CardCriteria.from_card(
                card, other_names=all_names, ambiguous=ambiguous
            )

            # 番号も「◯弾」も無く決められない出品でも、写真の指紋が
            # 走査のときに取れていれば（sale_listings.image_phash）、
            # 取り直さずにここで使える。
            image_series_match = None
            if ambiguous and listing.image_phash is not None:
                own_phash = phash_by_id.get(listing.card_pk)
                sibling_phashes = [
                    phash_by_id[sid]
                    for sid in siblings.get(listing.card_pk, [])
                    if phash_by_id.get(sid) is not None
                ]
                if own_phash is not None and sibling_phashes:
                    image_series_match = listing_tracker.image_series_match(
                        listing.image_phash, own_phash, sibling_phashes
                    )
                    if image_series_match:
                        image_resolved += 1

            verdict = matching.evaluate(
                criteria,
                title=listing.title,
                description=listing.description_excerpt,
                weights=config.weights,
                threshold=config.threshold,
                rarity_mismatch_excludes=config.rarity_mismatch_excludes,
                image_series_match=image_series_match,
            )
            verdict = sibling_price.apply(
                verdict,
                listing.price,
                parallel_refs.get(listing.card_pk),
                sold=listing.listing_status == "sold",
            )
            if (
                verdict.is_adopted == listing.is_adopted
                and verdict.exclusion_reason == listing.exclusion_reason
                and verdict.score == listing.match_score
            ):
                continue

            changed += 1
            if listing.is_adopted and not verdict.is_adopted:
                to_excluded += 1
                key = verdict.exclusion_reason or "low_score"
                reasons[key] = reasons.get(key, 0) + 1
                if key == sibling_price.REASON and len(flipped_out) < 60:
                    flipped_out.append(
                        f"{card.card_id} {listing.listing_status} {listing.price}円 "
                        f"(パラレル相場 {verdict.details.get('parallel_reference')}円) "
                        f"{(listing.title or '')[:60]}"
                    )
            elif not listing.is_adopted and verdict.is_adopted:
                to_adopted += 1
                if len(flipped_in) < 15:
                    flipped_in.append(
                        f"{card.card_id} {listing.exclusion_reason} "
                        f"{listing.price}円 {(listing.title or '')[:60]}"
                    )

            if not args.dry_run:
                listing.match_score = verdict.score
                listing.is_adopted = verdict.is_adopted
                listing.exclusion_reason = verdict.exclusion_reason

        logger.info(
            "対象 %d件 / 判定が変わる %d件（採用→除外 %d / 除外→採用 %d）",
            len(listings),
            changed,
            to_excluded,
            to_adopted,
        )
        logger.info(
            "  うち、弾を決められない出品: %d件（番号も弾も書いていないもの）"
            " / 写真の指紋で見分けられた: %d件",
            ambiguous_listings,
            image_resolved,
        )
        for reason, count in sorted(reasons.items(), key=lambda x: -x[1]):
            logger.info("  採用→除外の内訳: %s %d件", reason, count)
        for line in flipped_in:
            logger.info("  除外→採用の例: %s", line)
        for line in flipped_out:
            logger.info("  パラレルの疑いで除外: %s", line)

        if args.dry_run:
            db.rollback()
            logger.info("--dry-run なので保存しませんでした")


if __name__ == "__main__":
    main()
