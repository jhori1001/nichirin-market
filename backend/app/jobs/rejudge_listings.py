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
from app.services import listing_tracker, matching, normalize, series_price, sibling_price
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

        # 対になるカードの相場は、付け直しで変わる前の採用状況から出す
        # （途中で揺れないように）
        sibling_refs = sibling_price.sibling_references(db, "yahoo_flea")
        # 弾違いの相手カードの相場も、付け直しで変わる前の採用状況から出す
        series_refs = series_price.series_references(db, "yahoo_flea")
        for pk, ref in sorted(sibling_refs.items()):
            logger.info(
                "  対になる%sの相場 %s: 販売中 %s円 / 売れた %s円",
                "パラレル" if ref.sibling_is_parallel else "通常版",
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
        ambiguous_listings = 0
        by_image = 0
        # 番号の無いプロモ（名前で引く）。同じ名前の別のプロモへ移すときに使う
        promo_cards_by_name = {
            c.name: c
            for c in cards.values()
            if c.card_id is None and c.rarity == "PR" and c.name and c.is_active
        }
        moved: dict[str, int] = {}
        moved_examples: list[str] = []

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

            # 絵で見分けた出品、手で除外した出品は触らない。文字のルールで
            # 付け直すと、また元の判定に戻してしまい、毎晩ひっくり返る
            raw = listing.raw if isinstance(listing.raw, dict) else {}
            if "image_match" in raw:
                by_image += 1
                continue
            if "manual_exclude" in raw:
                continue

            # カード番号の無いプロモカード（card_id無し・rarity=PR）は、
            # evaluate() ではなく別の判定（matching.evaluate_promo）を使う。
            # evaluate() は「プロモ」「PROMO」を除外キーワードとして扱うため
            # （ロケテスト・先行配布版を通常カードの相場から除くための仕組み）、
            # ここで evaluate() にかけると本来採用すべきプロモ自身の出品まで
            # 軒並み除外されてしまう（2026-10-12、毎晩のrejudgeで冨岡義勇
            # プロモの相場が消える不具合として発覚）。
            #
            # ただし、このカード自身の判定を一切付け直さないと、巡回側
            # （scan_all_promo）が新しく見つけた出品にしか新ルールが効かない。
            # 巡回の保存処理（_bulk_upsert_open_listings）は「スコアが上がる
            # ときだけ上書きする」仕組み（複数カードの検索に同じ出品がヒット
            # したときに、より合うカードを勝たせるため）なので、ルールを
            # 厳しくして採用→除外にしたい変更（例: PSA・ARS鑑定品の除外）は
            # 巡回を何度回しても反映されない。ここで evaluate_promo を使って
            # 付け直す（2026-10-21、冨岡義勇プロモのARS10鑑定品出品が、
            # 除外ルール追加後も巡回を回しても採用のままだった不具合への対応）。
            if card.card_id is None:
                if card.rarity != "PR":
                    continue
                verdict = matching.evaluate_promo(
                    title=listing.title,
                    description=listing.description_excerpt,
                    card_name=normalize.strip_display_suffix(card.name),
                    card_label=card.name,
                    first_seen_at=listing.first_seen_at,
                )
                # 同じ名前の別のプロモの出品だった（2026-11-11、冨岡義勇の
                # キャンペーン版・配布版）。そちらのカードへ移して判定し直す
                if verdict.exclusion_reason == matching.OTHER_PROMO_REASON:
                    target_label = matching.promo_variant_of(
                        listing.title, listing.description_excerpt, card.name,
                        listing.first_seen_at,
                    )
                    target = promo_cards_by_name.get(target_label or "")
                    if target is not None:
                        verdict = matching.evaluate_promo(
                            title=listing.title,
                            description=listing.description_excerpt,
                            card_name=normalize.strip_display_suffix(target.name),
                            card_label=target.name,
                            first_seen_at=listing.first_seen_at,
                        )
                        moved[f"{card.name} → {target.name}"] = (
                            moved.get(f"{card.name} → {target.name}", 0) + 1
                        )
                        if len(moved_examples) < 40:
                            moved_examples.append(
                                f"{listing.listing_status} {listing.price}円 "
                                f"{'採用' if verdict.is_adopted else verdict.exclusion_reason} "
                                f"{(listing.title or '')[:60]}"
                            )
                        if not args.dry_run:
                            listing.card_pk = target.id
                            listing.match_score = verdict.score
                            listing.is_adopted = verdict.is_adopted
                            listing.exclusion_reason = verdict.exclusion_reason
                        continue
            else:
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
                verdict = matching.evaluate(
                    criteria,
                    title=listing.title,
                    description=listing.description_excerpt,
                    weights=config.weights,
                    threshold=config.threshold,
                    rarity_mismatch_excludes=config.rarity_mismatch_excludes,
                )
                verdict = sibling_price.apply(
                    verdict,
                    listing.price,
                    sibling_refs.get(listing.card_pk),
                    sold=listing.listing_status == "sold",
                )
                verdict = series_price.apply(
                    verdict,
                    listing.price,
                    series_refs.get(listing.card_pk),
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
                if (
                    key in (sibling_price.REASON, sibling_price.NORMAL_REASON)
                    and len(flipped_out) < 60
                ):
                    side = "パラレル" if key == sibling_price.REASON else "通常版"
                    flipped_out.append(
                        f"{card.card_id} {listing.listing_status} {listing.price}円 "
                        f"({side}相場 {verdict.details.get('sibling_reference')}円) "
                        f"{(listing.title or '')[:60]}"
                    )
            elif not listing.is_adopted and verdict.is_adopted:
                to_adopted += 1
                if len(flipped_in) < 15:
                    flipped_in.append(
                        f"{card.card_id or card.name} {listing.exclusion_reason} "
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
            "  うち、弾を決められない出品: %d件（番号も弾も書いていないもの）",
            ambiguous_listings,
        )
        logger.info("  絵で見分けたので触らなかった出品: %d件", by_image)
        for reason, count in sorted(reasons.items(), key=lambda x: -x[1]):
            logger.info("  採用→除外の内訳: %s %d件", reason, count)
        for key, count in moved.items():
            logger.info("  別のプロモへ移す: %s %d件", key, count)
        for line in moved_examples:
            logger.info("  移す出品の例: %s", line)
        for line in flipped_in:
            logger.info("  除外→採用の例: %s", line)
        for line in flipped_out:
            logger.info("  対になるカードの値段で除外: %s", line)

        if args.dry_run:
            db.rollback()
            logger.info("--dry-run なので保存しませんでした")


if __name__ == "__main__":
    main()
