"""相場から離れた価格の除外を厳しくする

実データ（A01-008 冨岡義勇 URパラレル、完美品・採用のみ）:
  102件  2,350 〜 38,000円  中央値 10,900

同じカード・同じ状態でこの開きは単品では起こらない。まとめ売りや
強気すぎる値付けが混ざっており、平均が実勢から離れる原因になっていた。

  pricing.median_upper_ratio  2.0 → 1.8
  pricing.median_lower_ratio  0.5 → 0.55
  pricing.hard_ratio          6.0 → 3.0

中央値の1.8倍を超える／0.55倍を下回るものを落とす。
hard_ratio はIQRを計算する前に桁違いを落とすための保険で、
こちらも6倍から3倍に狭めた。

Revision ID: 0010_tighten_outliers
Revises: 0009_window_21days
"""

from alembic import op
import sqlalchemy as sa


revision = "0010_tighten_outliers"
down_revision = "0009_window_21days"
branch_labels = None
depends_on = None

CHANGES = {
    "pricing.median_upper_ratio": ("1.8", "2.0"),
    "pricing.median_lower_ratio": ("0.55", "0.5"),
    "pricing.hard_ratio": ("3.0", "6.0"),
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
