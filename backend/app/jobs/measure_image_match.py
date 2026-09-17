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
        correct = wrong = undecided = failed = 0
        margins_right: list[float] = []
        margins_wrong: list[float] = []
        wrong_examples: list[str] = []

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

                verdict = card_image_hash.compare(
                    photo, candidates, min_margin=args.min_margin
                )
                if verdict.winner is None:
                    undecided += 1
                elif verdict.winner == card.id:
                    correct += 1
                    margins_right.append(verdict.margin)
                else:
                    wrong += 1
                    margins_wrong.append(verdict.margin)
                    if len(wrong_examples) < 12:
                        picked = by_pk.get(verdict.winner)
                        wrong_examples.append(
                            f"{card.card_id} を {picked.card_id if picked else '?'} と判定"
                            f"（差 {verdict.margin:.3f}）{(listing.title or '')[:56]}"
                        )
        finally:
            client.close()

        decided = correct + wrong
        tried = decided + undecided
        logger.info("─" * 60)
        logger.info("試した出品 %d件 / 画像を取れなかった %d件", tried, failed)
        logger.info(
            "  決められた %d件（正解 %d / 不正解 %d）", decided, correct, wrong
        )
        logger.info("  差が小さくて決めなかった %d件", undecided)
        if decided:
            logger.info("  決めたときの正解率: %.1f%%", 100 * correct / decided)
        if tried:
            logger.info("  全体で正解を出せた割合: %.1f%%", 100 * correct / tried)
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
        for line in wrong_examples:
            logger.info("  取り違えの例: %s", line)

        # 使う価値があるかの目安
        if decided and correct / decided >= 0.95:
            logger.info("→ 決めたときの正解率が95%%以上。判定に使う価値があります")
        elif decided:
            logger.info("→ 正解率が足りません。いまのまま文字だけで判定するほうが安全です")


if __name__ == "__main__":
    main()
