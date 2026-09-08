"""外れ値の除外を 0010 の前に戻す

0010 で中央値まわりの許容幅を狭めたが、実際の相場に対して落としすぎだった。
取引が少ないカードだと正常な値まで落ちてしまい、数字がおかしくなる。

  pricing.median_upper_ratio  1.8 → 2.0
  pricing.median_lower_ratio  0.55 → 0.5
  pricing.hard_ratio          3.0 → 6.0

まとめ売りや別カードの混入は、価格の幅で落とすのではなく
matching 側（set / bulk / other_names など）で落とすほうが確実なので、
価格の幅は元の広さに戻しておく。

Revision ID: 0011_revert_outliers
Revises: 0010_tighten_outliers
"""

from alembic import op
import sqlalchemy as sa


revision = "0011_revert_outliers"
down_revision = "0010_tighten_outliers"
branch_labels = None
depends_on = None

# key: (戻す値, 0010 で入れた値)
CHANGES = {
    "pricing.median_upper_ratio": ("2.0", "1.8"),
    "pricing.median_lower_ratio": ("0.5", "0.55"),
    "pricing.hard_ratio": ("6.0", "3.0"),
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
    _apply({k: new for k, (new, _o) in CHANGES.items()})


def downgrade() -> None:
    _apply({k: old for k, (_n, old) in CHANGES.items()})
