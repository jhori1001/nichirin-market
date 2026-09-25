"""画像でカードを見分けられるか、答え合わせをする。

なぜ先に測るのか
----------------
出品写真はスリーブ越し・斜め・照明の映り込み・背景つきで、1枚に何枚も
写っていることもある。当たるかどうかは理屈では決まらないので、
実際のデータで測ってから使うかどうかを決める。

答えの分かっている問題の作り方
------------------------------
タイトルにカード番号が書いてある出品は、正解が分かっている。
その写真を「番号を見なかったことにして」画像だけで判定させ、
本来の番号と一致するかを数える。

比べる相手は、そのカードと「弾ちがいの同じ名前・同じレアリティ」の
カード。実際に迷うのはその2枚なので、そこだけを問題にする。

    python -m app.jobs.measure_image_match
    python -m app.jobs.measure_image_match --limit 200

Yahoo!フリマの画像置き場から、出品のサムネイルを間隔を空けて取得する。
カード側の画像は自前のDB（card_images）から読む。公式へは行かない。
"""

from __future__ import annotations

import argparse
import collections
import logging

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.collectors.http import PoliteClient
from app.config import settings
from app.db import session_scope
from app.models import Card, CardImage, SaleListing
from app.services import card_image_hash, normalize

logger = logging.getLogger(__name__)

# 出品画像を取りに行く間隔（秒）
FETCH_INTERVAL = 1.0

# 迷う組（弾ちがいで名前・レアリティ・パラレル区分が同じ）を作るときの鍵
GroupKey = tuple[str, str | None, bool]


def _card_fingerprints(db: Session) -> dict[int, card_image_hash.Fingerprint]:
    """カードごとの、表面画像の特徴。自前のDBから読む。"""
    rows = db.execute(
        select(CardImage.card_pk, CardImage.data).where(
            CardImage.side == "front", CardImage.variant == "thumb"
        )
    ).all()
    out: dict[int, card_image_hash.Fingerprint] = {}
    for card_pk, data in rows:
        try:
            out[card_pk] = card_image_hash.Fingerprint.of(data)
        except Exception as exc:  # 画像が壊れていても全体は止めない
            logger.warning("カード画像を読めません card_pk=%s: %s", card_pk, exc)
    return out


def _rival_groups(cards: list[Card]) -> dict[int, list[int]]:
    """カード → 弾ちがいで紛らわしい相手たち。"""
    groups: dict[GroupKey, list[Card]] = collections.defaultdict(list)
    for card in cards:
        if card.name:
            groups[(normalize.compact(card.name), card.rarity, bool(card.is_parallel))].append(card)

    rivals: dict[int, list[int]] = {}
    for group in groups.values():
        if len(group) < 2:
            continue
        for card in group:
            rivals[card.id] = [other.id for other in group if other.id != card.id]
    return rivals


def main() -> None:
    parser = argparse.ArgumentParser(description="画像判定の答え合わせ")
    parser.add_argument("--limit", type=int, default=300, help="試す出品の上限")
    parser.add_argument(
        "--min-margin",
        type=float,
        default=0.10,
        help="1位と2位の差がこれ未満なら「決められない」とする",
    )
    args = parser.parse_args()

    logging.basicConfig(
        level=settings.log_level, format="%(asctime)s %(levelname)-5s [%(name)s] %(message)s"
    )

    with session_scope() as db:
        cards = list(db.execute(select(Card).where(Card.is_active.is_(True))).scalars())
        by_pk = {c.id: c for c in cards}
        rivals = _rival_groups(cards)
        logger.info("弾ちがいで紛らわしいカード: %d枚", len(rivals))

        prints = _card_fingerprints(db)
        logger.info("画像の特徴を出せたカード: %d枚", len(prints))

        # 答えの分かっている出品 = タイトルに自分の番号が書いてあるもの
        listings = list(
            db.execute(
                select(SaleListing)
                .where(SaleListing.image_url.is_not(None))
                .order_by(SaleListing.id.desc())
            ).scalars()
        )

        exam: list[tuple[SaleListing, Card, list[int]]] = []
        for listing in listings:
            card = by_pk.get(listing.card_pk)
            if card is None or card.id not in rivals:
                continue
            own = normalize.canonical_card_id(card.card_id)
            found = normalize.extract_card_ids(listing.title or "")
            # 自分の番号だけが書いてある＝正解がはっきりしている出品
            if own and found == {own}:
                exam.append((listing, card, rivals[card.id]))
            if len(exam) >= args.limit:
                break

        logger.info("答えの分かっている出品: %d件", len(exam))
        if not exam:
            logger.info("番号つきの出品がまだ足りません。日が経ってから試してください")
            return

        client = PoliteClient(min_interval_sec=FETCH_INTERVAL)
        failed = 0
        # (差, 正解だったか) を全件ぶん貯める
        results: list[tuple[float, bool]] = []
        margins_right: list[float] = []
        margins_wrong: list[float] = []
        wrong_examples: list[tuple[float, str]] = []

        try:
            for listing, card, rival_ids in exam:
                try:
                    response = client.get(listing.image_url)
                    photo = card_image_hash.Fingerprint.of(response.content)
                except Exception as exc:  # noqa: BLE001  取れない画像は数えて飛ばす
                    failed += 1
                    logger.debug("画像を取れません %s: %s", listing.external_id, exc)
                    continue

                candidates = {
                    pk: prints[pk]
                    for pk in [card.id, *rival_ids]
                    if pk in prints
                }
                if len(candidates) < 2:
                    failed += 1
                    continue

                # しきい値0で判定させて、差と正誤だけ覚えておく。
                # あとから何段階でも評価できる（画像を取り直さずに済む）
                verdict = card_image_hash.compare(photo, candidates, min_margin=0.0)
                hit = verdict.winner == card.id
                results.append((verdict.margin, hit))
                if hit:
                    margins_right.append(verdict.margin)
                else:
                    margins_wrong.append(verdict.margin)
                    picked = by_pk.get(verdict.winner)
                    wrong_examples.append((
                        verdict.margin,
                        f"{card.card_id} を {picked.card_id if picked else '?'} と判定"
                        f"（差 {verdict.margin:.3f}）{(listing.title or '')[:56]}",
                    ))
        finally:
            client.close()

        logger.info("─" * 64)
        logger.info("答え合わせした出品 %d件 / 画像を取れなかった %d件", len(results), failed)
        if margins_right:
            logger.info(
                "  正解のときの差: 最小 %.3f / 平均 %.3f",
                min(margins_right),
                sum(margins_right) / len(margins_right),
            )
        if margins_wrong:
            logger.info(
                "  不正解のときの差: 最大 %.3f / 平均 %.3f",
                max(margins_wrong),
                sum(margins_wrong) / len(margins_wrong),
            )

        # しきい値ごとの成績。厳しくするほど、決める件数は減るが正解率は上がる
        logger.info("")
        logger.info("  しきい値   決めた   正解   不正解   正解率   拾えた割合")
        best_line = None
        for threshold in [0.00, 0.05, 0.10, 0.12, 0.15, 0.18, 0.20, 0.25, 0.30]:
            decided = [hit for margin, hit in results if margin >= threshold]
            if not decided:
                continue
            right = sum(1 for hit in decided if hit)
            wrong_n = len(decided) - right
            accuracy = right / len(decided)
            coverage = right / len(results) if results else 0.0
            logger.info(
                "  %8.2f %7d %6d %8d %7.1f%% %10.1f%%",
                threshold,
                len(decided),
                right,
                wrong_n,
                100 * accuracy,
                100 * coverage,
            )
            # 1件も間違えないうちで、いちばん多く拾えるところ
            if wrong_n == 0 and (best_line is None or coverage > best_line[1]):
                best_line = (threshold, coverage)

        for _, line in sorted(wrong_examples, key=lambda x: -x[0]):
            logger.info("  取り違えの例: %s", line)

        logger.info("")
        if best_line:
            logger.info(
                "→ しきい値 %.2f なら1件も間違えずに、紛らわしい出品の %.0f%% を拾えます",
                best_line[0],
                100 * best_line[1],
            )
        else:
            logger.info("→ どのしきい値でも取り違えが残ります。組み込みは見送るべきです")


if __name__ == "__main__":
    main()
