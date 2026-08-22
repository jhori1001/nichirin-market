"""カードマスタ CSV の入出力 CLI。

  # テンプレートを書き出す（backend/data/card_master_seed.csv）
  docker compose exec api python -m app.jobs.master_csv export

  # 手入力した CSV を取り込む
  docker compose exec api python -m app.jobs.master_csv import
"""

from __future__ import annotations

import argparse
import logging

from app.config import settings
from app.db import session_scope
from app.services import card_master

DEFAULT_PATH = "data/card_master_seed.csv"


def main() -> None:
    parser = argparse.ArgumentParser(description="カードマスタCSVの入出力")
    parser.add_argument("action", choices=["export", "import"])
    parser.add_argument("--path", default=DEFAULT_PATH, help=f"CSVパス（既定: {DEFAULT_PATH}）")
    args = parser.parse_args()

    logging.basicConfig(
        level=settings.log_level, format="%(asctime)s %(levelname)-5s [%(name)s] %(message)s"
    )

    with session_scope() as db:
        if args.action == "export":
            count = card_master.export_template(db, args.path)
            print(f"{count} 行を {args.path} に書き出しました。")
            print("card_id / name / is_parallel を埋めてから import してください。")
        else:
            result = card_master.import_csv(db, args.path)
            print(f"読み込み {result.total_rows} 行 / 更新 {result.updated} 行 "
                  f"/ 変更なし {result.skipped_no_change} 行")
            if result.not_found:
                print(f"DBに存在しない konami_image_key: {len(result.not_found)} 件")
                for key in result.not_found[:10]:
                    print(f"  - {key}")
            for error in result.errors:
                print(f"[ERROR] {error}")

        complete, total = card_master.master_completion(db)
        print(f"マスタ整備率: {complete}/{total}")


if __name__ == "__main__":
    main()
