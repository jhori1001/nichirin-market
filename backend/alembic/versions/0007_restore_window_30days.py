"""集計期間を30日（不足時90日）に戻す

0006 で20日に狭めたが、この市場の取引ペース（1日あたり約2.75件／60枚）では
20日に入る成約が1枚あたり数件しかなく、価格を出せるカードが5枚前後まで
減ってしまう。数字の正しさと引き換えに、表として成立しなくなる。

0006 を消すのではなく、打ち消す変更として入れている。
Neon には既に 0006 が適用済みで、履歴を消すと不整合になるため。

Revision ID: 0007_restore_window_30days
Revises: 0006_window_20days
"""

from alembic import op
import sqlalchemy as sa


revision = "0007_restore_window_30days"
down_revision = "0006_window_20days"
branch_labels = None
depends_on = None


# key -> (戻す値, 0006で入れた値)
CHANGES = {
    "pricing.window_days": ("30", "20"),
    "pricing.window_days_fallback": ("90", "20"),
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
    _apply({key: new for key, (new, _old) in CHANGES.items()})


def downgrade() -> None:
    _apply({key: old for key, (_new, old) in CHANGES.items()})
