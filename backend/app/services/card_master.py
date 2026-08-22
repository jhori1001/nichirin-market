"""カードマスタ（card_id / カード名）の CSV 入出力。

KONAMI公式HTMLにはカードIDとカード名が存在しないため（docs/00_design.md R-2）、
  1. crawl_konami で 60 枚ぶんの行を作る
  2. export_template で CSV を書き出す
  3. カード画像を見ながら card_id と name を手入力する（60枚なので1時間程度）
  4. import_csv で DB に流し込む
という手順でマスタを完成させる。将来 OCR を足す場合もこの CSV を出力すればよい。
"""

from __future__ import annotations

import csv
import dataclasses
from pathlib import Path

from sqlalchemy import nulls_last, select
from sqlalchemy.orm import Session

from app.models import Card

# Excel で開いても文字化けしないよう BOM 付き UTF-8 を使う
CSV_ENCODING = "utf-8-sig"

COLUMNS = [
    "konami_image_key",   # 主キー（絶対に編集しないこと）
    "card_id",            # ← 手入力 例: A01-001
    "name",               # ← 手入力 例: 竈門炭治郎
    "is_parallel",        # ← 手入力 true / false
    "search_keywords",    # ← 任意。メルカリ検索文字列を上書きしたい場合
    "card_type",          # 自動取得（参考表示）
    "rarity",             # 自動取得（参考表示）
    "battle_type",        # 自動取得（参考表示）
    "series",             # 自動取得（参考表示）
    "image_front_path",   # 手入力時に開く画像
    "official_url",
]

EDITABLE = {"card_id", "name", "is_parallel", "search_keywords"}
TRUE_VALUES = {"true", "1", "yes", "y", "○", "はい", "パラレル"}


@dataclasses.dataclass
class ImportResult:
    total_rows: int = 0
    updated: int = 0
    skipped_no_change: int = 0
    not_found: list[str] = dataclasses.field(default_factory=list)
    errors: list[str] = dataclasses.field(default_factory=list)


def export_template(db: Session, path: str | Path) -> int:
    """現在の cards を CSV に書き出す。既に入力済みの値はそのまま出力される。"""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)

    cards = (
        db.execute(
            select(Card).order_by(
                Card.card_type, Card.rarity, nulls_last(Card.card_id), Card.konami_image_key
            )
        )
        .scalars()
        .all()
    )

    with path.open("w", newline="", encoding=CSV_ENCODING) as fp:
        writer = csv.DictWriter(fp, fieldnames=COLUMNS)
        writer.writeheader()
        for card in cards:
            writer.writerow(
                {
                    "konami_image_key": card.konami_image_key,
                    "card_id": card.card_id or "",
                    "name": card.name or "",
                    "is_parallel": "true" if card.is_parallel else "false",
                    "search_keywords": card.search_keywords or "",
                    "card_type": card.card_type,
                    "rarity": card.rarity or "",
                    "battle_type": card.battle_type or "",
                    "series": card.series or "",
                    "image_front_path": card.image_front_path or "",
                    "official_url": card.official_url or "",
                }
            )
    return len(cards)


def import_csv(db: Session, path: str | Path) -> ImportResult:
    """CSV の編集可能列だけを DB に反映する。自動取得列は上書きしない。"""
    path = Path(path)
    result = ImportResult()

    with path.open("r", newline="", encoding=CSV_ENCODING) as fp:
        reader = csv.DictReader(fp)
        if reader.fieldnames is None or "konami_image_key" not in reader.fieldnames:
            raise ValueError("CSV に konami_image_key 列がありません")

        for line_no, row in enumerate(reader, start=2):
            result.total_rows += 1
            key = (row.get("konami_image_key") or "").strip()
            if not key:
                result.errors.append(f"{line_no}行目: konami_image_key が空です")
                continue

            card = db.execute(
                select(Card).where(Card.konami_image_key == key)
            ).scalar_one_or_none()
            if card is None:
                result.not_found.append(key)
                continue

            changed = False
            for column in EDITABLE:
                if column not in row:
                    continue
                raw = (row.get(column) or "").strip()
                if column == "is_parallel":
                    new_value: object = raw.lower() in TRUE_VALUES
                else:
                    new_value = raw or None
                if getattr(card, column) != new_value:
                    setattr(card, column, new_value)
                    changed = True

            if changed:
                result.updated += 1
            else:
                result.skipped_no_change += 1

    db.flush()
    return result


def master_completion(db: Session) -> tuple[int, int]:
    """(マスタ整備済み枚数, 全枚数) を返す。"""
    cards = db.execute(select(Card)).scalars().all()
    complete = sum(1 for c in cards if c.is_master_complete)
    return complete, len(cards)
