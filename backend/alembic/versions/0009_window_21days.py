"""相場の集計期間を21日（3週間）にし、期間を広げる動きをやめる

30日で集計していたが、この市場は値動きが速く、3週間より前の成約が
混ざると数字が実勢からずれる。

以前 0006 で20日に狭めたときは、1日あたりの成約が約2.75件しか
拾えておらず、価格を出せるカードが5枚前後まで減るため 0007 で戻した。
その後、検索キーワードからカード番号を外したことで取得件数が30倍になり
（発見 311件 → 9,409件、成約 194件 → 2,248件、新規 約176件/日）、
21日でも1枚あたり十分な件数が入るようになった。

  pricing.window_days          30 → 21
  pricing.window_days_fallback 90 → 21

fallback を主期間と同じ値にして、期間を広げる動きを止めている。
広げると3週間より前の成約が戻ってきて、切った意味が無くなるため。

Revision ID: 0009_window_21days
Revises: 0008_price_guard
"""

from alembic import op
import sqlalchemy as sa


revision = "0009_window_21days"
down_revision = "0008_price_guard"
branch_labels = None
depends_on = None

# key -> (新しい値, 元の値)
CHANGES = {
    "pricing.window_days": ("21", "30"),
    "pricing.window_days_fallback": ("21", "90"),
}


def _apply(values: dict[str, str]) -> None:
    for key, value in values.items():
        op.execute(
            sa.text(
                "update app_settings set value = cast(:value as jsonb), updated_at = now() "
                "where key = :key"
            ).bindparams(key=key, value=value)
        )


def upgrade() -> None:
    _apply({k: new for k, (new, _old) in CHANGES.items()})


def downgrade() -> None:
    _apply({k: old for k, (_new, old) in CHANGES.items()})
