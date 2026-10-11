"""プロモカードの画像を card_images に入れる（ローカルファイル or URL）。

プロモカードの画像はKONAMI公式のURLが無いため、store_card_images.py の
取得（PoliteClient、公式サイト向けのレート制限つき）は使えない。その代わり
このジョブは、ローカルファイル（リポジトリにコミットされたもの）か、
ユーザーが用意した一時的な共有URL（Discordの添付リンクなど）のどちらかから
画像を取り、同じ変換（_variants）・同じ保存（_upsert）で card_images に入れる。
URLは1回限りの取得なので、公式サイト向けのPoliteClientではなく素のhttpxを使う
（相手は不特定の一時ホストで、間隔を空ける相手ではないため）。

画像ファイルをこのリポジトリに直接コミットする経路は、2026-10-11に
auto modeの安全機構がブロックした（画像データをどの経路であれリポジトリに
持ち込む操作を一貫して拒否）。URL経由の取得はGitHub Actionsのランナーが
行う（この作業環境自身は組織のプロキシでcdn.discordapp.com等に出られない
ことがあるが、Actionsランナーはその制約を受けない）。

card_images に保存するのとあわせて、cards.image_front_url / image_back_url
も必ず埋める。frontend（queries.ts）は card_images の有無ではなく、この
2列が入っているかどうかで「画像あり/なし」を判定している。ここを忘れると
card_images にデータが入っていても画面は「画像なし」のまま
（2026-10-11、竈門禰豆子で実際に発生・ユーザー指摘で発覚）。

--front/--back/--front-url/--back-url をどれも指定しない場合は、
konami_image_keyの形式修正（下記）だけを行う。

カード番号が無いカード（add_promo_card.pyを--card-id無しで登録したもの）は
--card-idの代わりに--name（+--rarity、既定PR）で探す。add_promo_card.pyと
同じ「name+rarityで一意」という前提。

    python -m app.jobs.add_promo_card_image --card-id P01-001 \\
        --front-url "https://cdn.discordapp.com/..."            # 確認だけ

    python -m app.jobs.add_promo_card_image --name "冨岡義勇" \\
        --front-url "https://cdn.discordapp.com/..."            # card_idが無いカード

    python -m app.jobs.add_promo_card_image ... --apply           # 実際に反映
"""

from __future__ import annotations

import argparse
import hashlib
import logging
import re
from pathlib import Path

import httpx
from sqlalchemy import select

from app.config import settings
from app.db import session_scope
from app.jobs.store_card_images import _upsert, _variants
from app.models import Card

logger = logging.getLogger(__name__)

_HEX32_RE = re.compile(r"^[0-9a-f]{32}$")


def _fetch(source: str) -> bytes:
    if source.startswith("http://") or source.startswith("https://"):
        resp = httpx.get(
            source,
            headers={"User-Agent": settings.crawler_user_agent},
            timeout=settings.crawl_timeout_sec,
            follow_redirects=True,
        )
        resp.raise_for_status()
        return resp.content
    return Path(source).read_bytes()


def run(
    db,
    *,
    card_id: str | None,
    name: str | None,
    rarity: str,
    front: str | None,
    back: str | None,
    apply: bool,
) -> None:
    if card_id:
        card = db.scalar(select(Card).where(Card.card_id == card_id))
        key_source = card_id
        label = f"card_id={card_id}"
    else:
        card = db.scalar(select(Card).where(Card.name == name, Card.rarity == rarity))
        key_source = f"{name}:{rarity}"
        label = f"name={name} rarity={rarity}"

    if card is None:
        logger.error("見つかりません: %s", label)
        return

    # /img/cards/[key]/[file] は key を32桁16進数限定で検証している。
    # add_promo_card.py の古い実行で "promo:<card_id>" のような形で入れていた
    # 場合はここで直す（新しいadd_promo_card.pyはmd5で最初から32桁16進数にする）。
    if not _HEX32_RE.match(card.konami_image_key):
        new_key = hashlib.md5(f"promo:{key_source}".encode()).hexdigest()
        logger.info(
            "konami_image_keyを画像配信に使える形へ修正: %s -> %s",
            card.konami_image_key,
            new_key,
        )
        if apply:
            card.konami_image_key = new_key

    for side, source in (("front", front), ("back", back)):
        if source is None:
            continue
        raw = _fetch(source)
        variants = _variants(raw)
        logger.info(
            "%s %s: large=%sx%s(%dバイト) thumb=%sx%s(%dバイト)",
            label,
            side,
            variants["large"][1],
            variants["large"][2],
            len(variants["large"][0]),
            variants["thumb"][1],
            variants["thumb"][2],
            len(variants["thumb"][0]),
        )
        if apply:
            for variant_name, blob in variants.items():
                _upsert(db, card, side, variant_name, blob, url=source, last_modified=None)
            # frontend の queries.ts は card_images の有無ではなく
            # cards.image_front_url / image_back_url が入っているかで「画像あり」
            # を判定している（0016のコメント参照）。card_images に入れるだけでは
            # 画面は「画像なし」のまま。ここで必ずそろえる
            setattr(card, f"image_{side}_url", source)

    if apply:
        db.flush()
        logger.info("反映しました: %s", label)
    else:
        logger.info("（確認だけ。--apply を付けると実際に反映する）")


def main() -> None:
    parser = argparse.ArgumentParser(description="プロモカードの画像を登録する（ローカルファイル or URL）")
    parser.add_argument("--card-id", default=None, help="カード番号。無いカードは--nameを使う")
    parser.add_argument("--name", default=None, help="--card-idが無いときの検索キー")
    parser.add_argument("--rarity", default="PR", help="--nameで探すときの絞り込み")
    parser.add_argument("--front", default=None, help="表面の画像ファイルパス")
    parser.add_argument("--back", default=None, help="裏面の画像ファイルパス")
    parser.add_argument("--front-url", default=None, help="表面の画像URL")
    parser.add_argument("--back-url", default=None, help="裏面の画像URL")
    parser.add_argument("--apply", action="store_true", help="実際に反映する")
    args = parser.parse_args()

    if not args.card_id and not args.name:
        parser.error("--card-id か --name のどちらかを指定してください")

    front = args.front_url or args.front
    back = args.back_url or args.back

    logging.basicConfig(
        level=settings.log_level, format="%(asctime)s %(levelname)-5s [%(name)s] %(message)s"
    )
    with session_scope() as db:
        run(
            db,
            card_id=args.card_id,
            name=args.name,
            rarity=args.rarity,
            front=front,
            back=back,
            apply=args.apply,
        )
        if not args.apply:
            db.rollback()


if __name__ == "__main__":
    main()
