"""Phase 1 バッチ: KONAMI公式カードリストの収集。

  docker compose exec api python -m app.jobs.crawl_konami
  docker compose exec api python -m app.jobs.crawl_konami --skip-images
  docker compose exec api python -m app.jobs.crawl_konami --dry-run

処理:
  1. 公式カード一覧をファセット総当たりで取得（レアリティ/バトルタイプ/収録弾も復元）
  2. cards を konami_image_key で upsert（新規は first_seen_at、既存は last_seen_at 更新）
  3. 今回出現しなかった既存カードは、そのまま残す（無効にはしない）
  4. カード画像を Last-Modified 差分でダウンロード
  5. batches / crawl_logs に結果を記録
"""

from __future__ import annotations

import argparse
import datetime as dt
import logging
from pathlib import Path

from sqlalchemy import select

from app.collectors.konami import CollectedCard, KonamiCollector
from app.config import settings
from app.db import session_scope
from app.jobs.runner import batch_run
from app.models import Card, LogStatus
from app.services import thumbnails

logger = logging.getLogger(__name__)

JOB_NAME = "crawl_konami"
IMAGE_SUBDIR = "cards"

# 自動取得できる属性。CSV手入力の card_id / name / is_parallel は絶対に上書きしない。
AUTO_FIELDS = (
    "card_type",
    "rarity",
    "battle_type",
    "series",
    "series_code",
    "image_front_url",
    "image_back_url",
    "official_url",
    "konami_element_id",
)


def _storage_root() -> Path:
    return Path(settings.storage_dir)


def _apply_auto_fields(card: Card, collected: CollectedCard) -> bool:
    """自動取得値を反映。None（＝そのファセット取得に失敗）では上書きしない。"""
    changed = False
    for field in AUTO_FIELDS:
        new_value = getattr(collected, field)
        if new_value is None:
            continue
        if getattr(card, field) != new_value:
            setattr(card, field, new_value)
            changed = True
    return changed


def run(*, skip_images: bool = False, skip_facets: bool = False, dry_run: bool = False) -> dict:
    now = dt.datetime.now(dt.timezone.utc)
    stats: dict = {
        "fetched": 0,
        "created": 0,
        "updated": 0,
        "deactivated": 0,
        "images_downloaded": 0,
        "images_skipped": 0,
        "image_errors": 0,
        "requests": 0,
    }

    with batch_run(JOB_NAME) as ctx:
        with KonamiCollector() as collector:
            collected_cards: list[CollectedCard] = []

            with ctx.step(f"{JOB_NAME}.collect", target_url=collector.url):
                collected_cards = collector.collect(with_facets=not skip_facets)

            stats["fetched"] = len(collected_cards)
            stats["requests"] = collector.request_count
            logger.info("公式から %d 枚を取得しました", len(collected_cards))

            if not collected_cards:
                ctx.stats = stats
                logger.error("1枚も取得できませんでした。HTML構造の変更を疑ってください。")
                return stats

            if dry_run:
                ctx.stats = stats
                for card in collected_cards[:5]:
                    logger.info("dry-run: %s", card)
                logger.info("--dry-run のため DB へは書き込みませんでした")
                return stats

            # ---------------- cards の upsert ----------------
            seen_keys = {c.konami_image_key for c in collected_cards}
            with session_scope() as db:
                existing = {
                    card.konami_image_key: card
                    for card in db.execute(select(Card)).scalars().all()
                }

                for collected in collected_cards:
                    card = existing.get(collected.konami_image_key)
                    if card is None:
                        card = Card(
                            konami_image_key=collected.konami_image_key,
                            card_type=collected.card_type,
                            first_seen_at=now,
                            last_seen_at=now,
                        )
                        _apply_auto_fields(card, collected)
                        card.is_active = True
                        db.add(card)
                        stats["created"] += 1
                    else:
                        if _apply_auto_fields(card, collected):
                            stats["updated"] += 1
                        card.last_seen_at = now
                        card.is_active = True

                for key, card in existing.items():
                    if key not in seen_keys and card.is_active:
                        # 公式の一覧から消えても無効にはしない。
                        # 相場サイトとしては、販売が終わった弾こそ価値がある
                        # （2弾が出た日に1弾が一覧から消え、60枚すべてを
                        # 無効にして画面から落としてしまった）。
                        stats["missing"] = stats.get("missing", 0) + 1
                        logger.info("公式の一覧に出てこなかったカード（残します）: %s", key)

                db.flush()

            ctx.log(
                f"{JOB_NAME}.upsert",
                LogStatus.SUCCESS,
                fetched_count=stats["fetched"],
                message=(
                    f"created={stats['created']} updated={stats['updated']} "
                    f"deactivated={stats['deactivated']}"
                ),
            )

            # ---------------- 画像のダウンロード ----------------
            if not skip_images:
                image_root = _storage_root() / IMAGE_SUBDIR
                with session_scope() as db:
                    cards = (
                        db.execute(select(Card).where(Card.is_active.is_(True)))
                        .scalars()
                        .all()
                    )
                    for card in cards:
                        for side in ("front", "back"):
                            url = getattr(card, f"image_{side}_url")
                            if not url:
                                continue
                            dest = image_root / f"{card.konami_image_key}_{side}.webp"
                            known = getattr(card, f"image_{side}_last_modified")
                            try:
                                result = collector.download_image(
                                    url, dest, known_last_modified=known
                                )
                            except Exception as exc:  # noqa: BLE001
                                stats["image_errors"] += 1
                                ctx.log(
                                    f"{JOB_NAME}.image",
                                    LogStatus.FAILED,
                                    card_pk=card.id,
                                    target_url=url,
                                    message=f"{type(exc).__name__}: {exc}",
                                )
                                continue

                            # DBには /storage 配下からの相対パスを持たせる
                            setattr(
                                card,
                                f"image_{side}_path",
                                f"{IMAGE_SUBDIR}/{dest.name}",
                            )
                            if result.last_modified:
                                setattr(card, f"image_{side}_last_modified", result.last_modified)
                            if result.skipped:
                                stats["images_skipped"] += 1
                            else:
                                stats["images_downloaded"] += 1
                    db.flush()

                # 一覧表示用のサムネイルを作る（新規ぶんだけ作られる）
                try:
                    thumb_stats = thumbnails.generate_all()
                    stats["thumbs_created"] = thumb_stats["created"]
                except Exception as exc:  # noqa: BLE001
                    logger.warning("サムネイル生成に失敗しました: %s", exc)

                stats["requests"] = collector.request_count
                ctx.log(
                    f"{JOB_NAME}.images",
                    LogStatus.SUCCESS,
                    fetched_count=stats["images_downloaded"],
                    message=(
                        f"downloaded={stats['images_downloaded']} "
                        f"skipped={stats['images_skipped']} errors={stats['image_errors']}"
                    ),
                )

        ctx.stats = stats

    return stats


def main() -> None:
    parser = argparse.ArgumentParser(description="KONAMI公式カードリストを収集します")
    parser.add_argument("--skip-images", action="store_true", help="画像をダウンロードしない")
    parser.add_argument(
        "--skip-facets",
        action="store_true",
        help="レアリティ/バトルタイプ/収録弾の絞り込み取得を省略する（高速だが属性が埋まらない）",
    )
    parser.add_argument("--dry-run", action="store_true", help="DBに書き込まない")
    args = parser.parse_args()

    logging.basicConfig(
        level=settings.log_level,
        format="%(asctime)s %(levelname)-5s [%(name)s] %(message)s",
    )

    stats = run(
        skip_images=args.skip_images, skip_facets=args.skip_facets, dry_run=args.dry_run
    )
    print("---- 結果 ----")
    for key, value in stats.items():
        print(f"{key:20s}: {value}")


if __name__ == "__main__":
    main()
