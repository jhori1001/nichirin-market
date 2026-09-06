"""相場の集計期間を20日にし、期間を広げる動きをやめる

30日で集計していたが、この市場は値上がりが速く、
20日より前の成約が混ざると平均が実勢より下に引っ張られていた。
実際 A01-008（冨岡義勇 URパラレル）では、同じ完美品でも
¥6,980〜¥14,200 と2倍の開きがあり、その大半は時期の違いだった。

あわせて「件数が足りなければ90日に広げる」動きもやめる。
広げると結局古い成約が入ってきて、20日で切った意味がなくなるため。
件数が足りないカードは相場を出さない。

Revision ID: 0006_window_20days
Revises: 0005_sold_date_window
"""

from alembic import op
import sqlalchemy as sa


revision = "0006_window_20days"
down_revision = "0005_sold_date_window"
branch_labels = None
depends_on = None


# key -> (新しい値, 元の値)
CHANGES = {
    "pricing.window_days": ("20", "30"),
    # 主期間と同じ値にすることで、期間を広げる動きを止める
    "pricing.window_days_fallback": ("20", "90"),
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
    op.execute(
        sa.text(
            "update app_settings "
            "set description = :d "
            "where key = 'pricing.window_days_fallback'"
        ).bindparams(
            d="件数が足りないときに広げる期間（日）。主期間と同じ値にすると広げない"
        )
    )


def downgrade() -> None:
    _apply({key: old for key, (_new, old) in CHANGES.items()})
