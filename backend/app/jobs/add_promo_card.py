"""プロモカードを手で1枚、cards に追加する。

プロモカード（P01-001など）はKONAMI公式のカード一覧ページに載っておらず、
crawl_konami.py の通常取り込みでは拾えない。konami_image_key も公式の
画像URLから取れる値が無いので、"promo:<card_id>" の md5（32桁16進数）を
合成値として入れる。/img/cards/[key]/[file] が key を32桁16進数限定
（KONAMIの画像URLのc=値の形）で検証しているため、合成値もその形に
そろえる必要がある（単なる "promo:P01-001" のような文字列だと画像が
常に404になる）。

カードによってはカード番号自体が印字されていない（2026-10-11、冨岡義勇の
プロモで確認）。その場合は --card-id を省略する。card_id は cards.card_id
で NULL 許容・unique なので登録はできるが、add_promo_card_image.py 側の
検索キーが無くなるため、konami_image_key は "promo:<name>:<rarity>" の
md5 にする（name+rarityで一意という前提。同名同レアのプロモが複数出たら
衝突するが、起きたときに考える）。

画像（card_images）は別。このジョブはカード情報（名前・ID・レアリティ・
ステータス欄などの表記上の情報）だけを入れる。image_front_url は空のままなので、
画面には「画像なし」のプレースホルダーで出る（0016と同じ、サポート済みの状態）。

    python -m app.jobs.add_promo_card \\
        --card-id P01-001 --name "竈門禰豆子" --battle-type 力 --rarity PR   # 確認だけ

    python -m app.jobs.add_promo_card --name "冨岡義勇" --battle-type 力 \\
        --rarity PR   # card_idが無いカード

    python -m app.jobs.add_promo_card ... --apply   # 実際に反映

なお体力・攻撃力・防御力・技名などカード面の数値情報は cards に列が無く、
このジョブでは入れない（既存のCard取り込みも同様に持っていない）。

"""

from __future__ import annotations

import argparse
import hashlib
import logging

from sqlalchemy import select

from app.config import settings
from app.db import session_scope
from app.models import Card, CardType

logger = logging.getLogger(__name__)


def run(
    db,
    *,
    card_id: str | None,
    name: str,
    battle_type: str | None,
    rarity: str,
    is_parallel: bool,
    apply: bool,
) -> None:
    key_source = card_id if card_id else f"{name}:{rarity}"
    konami_image_key = hashlib.md5(f"promo:{key_source}".encode()).hexdigest()

    existing = db.scalar(select(Card).where(Card.konami_image_key == konami_image_key))
    if existing is None and card_id:
        existing = db.scalar(select(Card).where(Card.card_id == card_id))
    if existing is not None:
        logger.error(
            "すでに存在します: id=%s card_id=%s konami_image_key=%s",
            existing.id,
            existing.card_id,
            existing.konami_image_key,
        )
        return

    card = Card(
        konami_image_key=konami_image_key,
        card_type=CardType.BATTLE,
        battle_type=battle_type,
        rarity=rarity,
        series=None,
        card_id=card_id,
        name=name,
        is_parallel=is_parallel,
        is_active=True,
    )

    logger.info(
        "追加予定: card_id=%s name=%s battle_type=%s rarity=%s is_parallel=%s konami_image_key=%s",
        card_id,
        name,
        battle_type,
        rarity,
        is_parallel,
        konami_image_key,
    )

    if apply:
        db.add(card)
        db.flush()
        logger.info("追加しました: id=%s", card.id)
    else:
        logger.info("（確認だけ。--apply を付けると実際に追加する）")


def main() -> None:
    parser = argparse.ArgumentParser(description="プロモカードを手で1枚、cards に追加する")
    parser.add_argument("--card-id", default=None, help="例: P01-001（印字が無ければ省略可）")
    parser.add_argument("--name", required=True)
    parser.add_argument("--battle-type", default=None, help="例: 力・弐・壱・藤（表記があれば）")
    parser.add_argument("--rarity", default="PR")
    parser.add_argument("--is-parallel", action="store_true")
    parser.add_argument("--apply", action="store_true", help="実際に反映する")
    args = parser.parse_args()

    logging.basicConfig(
        level=settings.log_level, format="%(asctime)s %(levelname)-5s [%(name)s] %(message)s"
    )
    with session_scope() as db:
        run(
            db,
            card_id=args.card_id,
            name=args.name,
            battle_type=args.battle_type,
            rarity=args.rarity,
            is_parallel=args.is_parallel,
            apply=args.apply,
        )
        if not args.apply:
            db.rollback()


if __name__ == "__main__":
    main()
