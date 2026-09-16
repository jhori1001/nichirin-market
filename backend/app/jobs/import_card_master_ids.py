"""カード番号とカード名を、画像から読み取った表で一括登録する。

公式HTMLにはカード番号もカード名も載っていない（docs/00_design.md R-2）。
そこで card-sheets ワークフローで自前DBのカード画像を一覧表にして、
裏面の右上（サポートは右下）に刷られている番号と名前を読み取り、
その結果を CSV にして流し込む。

CSV は `data/card_master_add.csv`。列は

    key_prefix,card_id,name,is_parallel,rarity

key_prefix は konami_image_key の先頭数文字。一覧表のラベルに出るのが
先頭8文字なので、そのまま書き写せるようにしてある。DBの中で1枚に
絞り込めなければ、その行はエラーにして全体を中止する（取り違えると
card_id は突合で +60 点、別カードの card_id は -100 点と重いので、
あいまいなまま入れるより止めたほうがよい）。

rarity は空欄なら触らない。パラレル（URの★つき）だけは公式の一覧に
レアリティが載っておらず DB が NULL のままなので、ここで補う。
既に入っている値は上書きしない。

  python -m app.jobs.import_card_master_ids            # 確認だけ
  python -m app.jobs.import_card_master_ids --apply    # 実際に書き込む
"""

from __future__ import annotations

import argparse
import csv
import logging
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import settings
from app.db import session_scope
from app.models import Card
from app.services.card_master import CSV_ENCODING, TRUE_VALUES, master_completion

logger = logging.getLogger(__name__)

DEFAULT_PATH = "data/card_master_add.csv"

# 先頭が短すぎると別のカードにも当たってしまう
MIN_PREFIX = 6


def _rows(path: Path) -> list[dict[str, str]]:
    with path.open("r", newline="", encoding=CSV_ENCODING) as fp:
        reader = csv.DictReader(fp)
        if reader.fieldnames is None or "key_prefix" not in reader.fieldnames:
            raise ValueError("CSV に key_prefix 列がありません")
        return [row for row in reader if (row.get("key_prefix") or "").strip()]


def run(db: Session, path: str | Path = DEFAULT_PATH, apply: bool = False) -> int:
    rows = _rows(Path(path))
    errors: list[str] = []
    planned: list[tuple[Card, dict[str, object]]] = []
    seen_prefix: set[str] = set()
    seen_card_id: set[str] = set()

    for line_no, row in enumerate(rows, start=2):
        prefix = (row.get("key_prefix") or "").strip().lower()
        card_id = (row.get("card_id") or "").strip()
        name = (row.get("name") or "").strip()
        rarity = (row.get("rarity") or "").strip()
        is_parallel = (row.get("is_parallel") or "").strip().lower() in TRUE_VALUES

        if len(prefix) < MIN_PREFIX:
            errors.append(f"{line_no}行目: key_prefix が短すぎます（{prefix}）")
            continue
        if prefix in seen_prefix:
            errors.append(f"{line_no}行目: key_prefix が重複しています（{prefix}）")
            continue
        seen_prefix.add(prefix)
        if not card_id or not name:
            errors.append(f"{line_no}行目: card_id と name は必須です（{prefix}）")
            continue
        if card_id in seen_card_id:
            errors.append(f"{line_no}行目: card_id が CSV 内で重複しています（{card_id}）")
            continue
        seen_card_id.add(card_id)

        matched = (
            db.execute(select(Card).where(Card.konami_image_key.like(f"{prefix}%")))
            .scalars()
            .all()
        )
        if not matched:
            errors.append(f"{line_no}行目: 該当するカードがありません（{prefix}）")
            continue
        if len(matched) > 1:
            keys = "/".join(c.konami_image_key for c in matched)
            errors.append(f"{line_no}行目: 1枚に絞り込めません（{prefix} → {keys}）")
            continue
        card = matched[0]

        # 同じ番号が別のカードに入っていないか。card_id は一意制約つきなので、
        # ここで止めないと commit の瞬間にまとめて失敗する
        holder = db.execute(
            select(Card).where(Card.card_id == card_id, Card.id != card.id)
        ).scalar_one_or_none()
        if holder is not None:
            errors.append(
                f"{line_no}行目: {card_id} は別のカードが使っています"
                f"（{holder.konami_image_key}）"
            )
            continue

        changes: dict[str, object] = {}
        if card.card_id != card_id:
            changes["card_id"] = card_id
        if card.name != name:
            changes["name"] = name
        if card.is_parallel != is_parallel:
            changes["is_parallel"] = is_parallel
        # レアリティは空欄を埋めるときだけ。公式から取れた値を消さない
        if rarity and not card.rarity:
            changes["rarity"] = rarity

        planned.append((card, changes))

    for message in errors:
        logger.error("%s", message)
    if errors:
        raise ValueError(f"{len(errors)} 件のエラーがあるため中止しました")

    changed = 0
    for card, changes in planned:
        if not changes:
            continue
        changed += 1
        logger.info(
            "%s → %s",
            card.konami_image_key,
            " ".join(f"{k}={v}" for k, v in changes.items()),
        )
        if apply:
            for column, value in changes.items():
                setattr(card, column, value)

    logger.info("読み込み %d 行 / 変更 %d 枚 / 変更なし %d 枚",
                len(rows), changed, len(planned) - changed)
    if not apply:
        logger.info("確認だけで終わります。書き込むには --apply を付けてください")
        # 何も変えていないので、このまま抜ければ commit しても実害はない
        return changed

    db.flush()
    complete, total = master_completion(db)
    logger.info("マスタ整備率: %d/%d", complete, total)
    return changed


def main() -> None:
    parser = argparse.ArgumentParser(description="カード番号と名前の一括登録")
    parser.add_argument("--path", default=DEFAULT_PATH, help=f"CSVパス（既定: {DEFAULT_PATH}）")
    parser.add_argument("--apply", action="store_true", help="実際にDBへ書き込む")
    args = parser.parse_args()

    logging.basicConfig(
        level=settings.log_level, format="%(asctime)s %(levelname)-5s [%(name)s] %(message)s"
    )

    with session_scope() as db:
        run(db, args.path, apply=args.apply)


if __name__ == "__main__":
    main()
