"""弾が決められなかった出品を、カードの絵で見分ける。

文字だけでは決まらなかったもの（exclusion_reason が ambiguous_series）
だけを相手にする。番号や弾が書いてある出品はすでに決まっているので触らない。

やること
--------
1. 出品のサムネイルを1枚取る
2. その写真を、候補カード（自分と、弾ちがいの同じ名前・レアリティ）の
   公式画像と見くらべる
3. 1位と2位の差がはっきりしていれば、そちらのカードの出品として採用する
4. 僅差なら、これまでどおりどちらにも入れない

しきい値の根拠
--------------
本番データ157件で答え合わせした結果（measure_image_match）。

    しきい値  決めた  正解  不正解  正解率
      0.10      69     67     2     97.1%
      0.12      61     61     0    100.0%
      0.15      45     45     0    100.0%

0.12 で取り違えが消えるが、いちばん惜しい取り違えが 0.120 だったので
すぐ隣になる。25%ぶん余裕を取って 0.15 にしてある。

取った画像の特徴は出品の raw に残す。次からは取り直さない
（決まらなかった出品を毎日取りに行かないため）。
"""

from __future__ import annotations

import argparse
import collections
import logging

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import settings
from app.collectors.http import PoliteClient
from app.db import session_scope
from app.models import Card, CardImage, SaleListing
from app.services import card_image_hash, matching, normalize, sibling_price
from app.services.sales_ingest import MatchingConfig

logger = logging.getLogger(__name__)

REASON = "ambiguous_series"

# 答え合わせで取り違えが消えた 0.12 に、余裕を足した値
MIN_MARGIN = 0.15

# 画像を取りに行く間隔（秒）と、1回の実行で見る上限
FETCH_INTERVAL = 1.0
DEFAULT_LIMIT = 600



def _card_prints(db: Session) -> dict[int, card_image_hash.Fingerprint]:
    rows = db.execute(
        select(CardImage.card_pk, CardImage.data).where(
            CardImage.side == "front", CardImage.variant == "thumb"
        )
    ).all()
    out: dict[int, card_image_hash.Fingerprint] = {}
    for card_pk, data in rows:
        try:
            out[card_pk] = card_image_hash.Fingerprint.of(data)
        except Exception as exc:  # noqa: BLE001
            logger.warning("カード画像を読めません card_pk=%s: %s", card_pk, exc)
    return out


def _rivals(cards: list[Card]) -> dict[int, list[int]]:
    """カード → 弾ちがいで紛らわしい相手たち。"""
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


def _saved_print(listing: SaleListing) -> card_image_hash.Fingerprint | None:
    """前に取ってある画像の特徴。無ければ None。"""
    raw = listing.raw or {}
    saved = raw.get("image_fp") if isinstance(raw, dict) else None
    if not isinstance(saved, dict):
        return None
    try:
        return card_image_hash.Fingerprint(
            dhash=int(saved["dhash"]), color=tuple(float(v) for v in saved["color"])
        )
    except (KeyError, TypeError, ValueError):
        return None


def run(db: Session, limit: int, apply: bool, min_margin: float) -> dict[str, int]:
    config = MatchingConfig.from_db(db)
    cards = list(db.execute(select(Card).where(Card.is_active.is_(True))).scalars())
    by_pk = {c.id: c for c in cards}
    all_names = tuple({c.name for c in cards if c.name})
    parallel_refs = sibling_price.parallel_references(db, "yahoo_flea")
    rivals = _rivals(cards)
    prints = _card_prints(db)
    logger.info("紛らわしいカード %d枚 / 画像を出せたカード %d枚", len(rivals), len(prints))

    targets = list(
        db.execute(
            select(SaleListing)
            .where(
                SaleListing.exclusion_reason == REASON,
                SaleListing.image_url.is_not(None),
            )
            .order_by(SaleListing.id.desc())
            .limit(limit)
        ).scalars()
    )
    logger.info("弾が決められなかった出品: %d件", len(targets))

    stats = collections.Counter()
    client = PoliteClient(min_interval_sec=FETCH_INTERVAL)
    try:
        for listing in targets:
            card = by_pk.get(listing.card_pk)
            if card is None or card.id not in rivals:
                stats["対象外"] += 1
                continue
            # 一度取り消した出品は、同じ理由で間違えるので二度と拾わない
            raw_now = listing.raw if isinstance(listing.raw, dict) else {}
            if "image_match_reverted" in raw_now:
                stats["取り消し済み"] += 1
                continue

            photo = _saved_print(listing)
            if photo is None:
                try:
                    response = client.get(listing.image_url)
                    photo = card_image_hash.Fingerprint.of(response.content)
                except Exception as exc:  # noqa: BLE001
                    stats["画像が取れない"] += 1
                    logger.debug("画像を取れません %s: %s", listing.external_id, exc)
                    continue
                stats["画像を取った"] += 1
                if apply:
                    # 次からは取り直さない
                    listing.raw = {
                        **(listing.raw or {}),
                        "image_fp": {"dhash": photo.dhash, "color": list(photo.color)},
                    }
            else:
                stats["保存済みの特徴を使った"] += 1

            candidates = {
                pk: prints[pk] for pk in [card.id, *rivals[card.id]] if pk in prints
            }
            if len(candidates) < 2:
                stats["候補が足りない"] += 1
                continue

            verdict = card_image_hash.compare(photo, candidates, min_margin=min_margin)
            if verdict.winner is None:
                stats["僅差で決められない"] += 1
                continue

            winner = by_pk.get(verdict.winner)
            if winner is None:
                stats["候補が足りない"] += 1
                continue

            # 弾が分かったことにして、文字のルールをもう一度通す。
            # 絵で分かるのは「どちらの弾か」だけで、セットかどうか・まとめ売りか
            # どうかは別の話。ここを飛ばすと「不死川玄弥 R C 2枚セット」のような
            # 出品が、絵で決まったというだけで相場に入ってしまう
            # （除外理由の優先順位では、弾の不明がセットより先に出るため）。
            judged = matching.evaluate(
                matching.CardCriteria.from_card(
                    winner, other_names=all_names, ambiguous=False
                ),
                title=listing.title,
                description=listing.description_excerpt,
                weights=config.weights,
                threshold=config.threshold,
                rarity_mismatch_excludes=config.rarity_mismatch_excludes,
            )
            judged = sibling_price.apply(
                judged,
                listing.price,
                parallel_refs.get(winner.id),
                sold=listing.listing_status == "sold",
            )

            if not judged.is_adopted:
                stats[f"弾は決まったが採らない（{judged.exclusion_reason}）"] += 1
                logger.info(
                    "  %s → %s だが採らない（%s）%s",
                    card.card_id,
                    winner.card_id,
                    judged.exclusion_reason,
                    (listing.title or "")[:46],
                )
                continue

            stats["絵で決まった"] += 1
            logger.info(
                "  %s → %s（差 %.3f / %d点）%s",
                card.card_id,
                winner.card_id,
                verdict.margin,
                judged.score,
                (listing.title or "")[:46],
            )
            if apply:
                listing.card_pk = winner.id
                listing.is_adopted = True
                listing.exclusion_reason = None
                listing.match_score = judged.score
                listing.raw = {
                    **(listing.raw or {}),
                    "image_match": {
                        "winner": winner.id,
                        "margin": verdict.margin,
                        **verdict.detail,
                    },
                }
    finally:
        client.close()

    for key, value in stats.most_common():
        logger.info("  %s: %d件", key, value)
    if not apply:
        logger.info("確認だけで終わります。反映するには --apply を付けてください")
    return dict(stats)


def revert(db: Session, apply: bool) -> int:
    """絵で決めた出品を、すべて「弾が決められない」に戻す。

    2026-09-18、1弾パラレル（A01-002）の相場に 13,999円の出品が2件、
    絵の判定で入っていた。1弾パラレルの取引はそれまで 4,800〜12,000円で、
    13,999円は2弾パラレルの値段。しきい値（0.15）を超えた差 0.164・0.174 で
    取り違えていた。

    パラレルは箔が光の当たり方で大きく見え方を変えるので、色と明暗で
    比べる方式が効かない。答え合わせの157件にこの組がほとんど無く、
    測定が足りていなかった。相場は正しさが先なので、全部取り消す。

    どのカードを指していたか（card_pk）は動かさない。除外に戻せば
    相場には効かないし、次の走査で点数の高いほうへ付け直される。
    記録は raw に image_match_reverted として残す（何をしたか追えるように、
    そして同じ出品を二度と絵で決めないように）。
    """
    rows = list(
        db.execute(select(SaleListing).where(SaleListing.raw["image_match"].is_not(None))).scalars()
    )
    reverted = 0
    for listing in rows:
        raw = dict(listing.raw or {})
        match = raw.pop("image_match", None)
        if match is None:
            continue
        reverted += 1
        logger.info(
            "  取り消し %s %s円 %s",
            listing.listing_status,
            listing.price,
            (listing.title or "")[:52],
        )
        if apply:
            raw["image_match_reverted"] = match
            listing.raw = raw
            listing.is_adopted = False
            listing.exclusion_reason = REASON
            # 名前20＋レアリティ10。弾が分からないときの点数
            listing.match_score = 30
    logger.info("絵で決めていた出品: %d件%s", reverted, "を取り消しました" if apply else "（確認だけ）")
    return reverted


def main() -> None:
    parser = argparse.ArgumentParser(description="弾が決められない出品を絵で見分ける")
    parser.add_argument("--limit", type=int, default=DEFAULT_LIMIT, help="1回に見る上限")
    parser.add_argument("--apply", action="store_true", help="実際に反映する")
    parser.add_argument("--min-margin", type=float, default=MIN_MARGIN, help="決めるのに要る差")
    parser.add_argument("--revert", action="store_true", help="絵で決めた出品をすべて取り消す")
    args = parser.parse_args()

    logging.basicConfig(
        level=settings.log_level, format="%(asctime)s %(levelname)-5s [%(name)s] %(message)s"
    )
    with session_scope() as db:
        if args.revert:
            revert(db, apply=args.apply)
        else:
            run(db, limit=args.limit, apply=args.apply, min_margin=args.min_margin)
        if not args.apply:
            db.rollback()


if __name__ == "__main__":
    main()
