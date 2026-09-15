"""販売中の出品の平均価格を日次相場に持たせる

グラフの主役を「売れた価格の平均」から「販売中の出品の平均」に替える。
売れた出品の検出が1日0〜1件しかなく、成約だけでは線が引けないカードが多いため。

外れ値の扱いは成約の相場と同じ（桁違いを落とし、四分位で外す）。
1人だけ極端な値段を付けても平均が引きずられないようにする。

Revision ID: 0015_add_average_asking_price
Revises: 0014_drop_fake_history
"""

import sqlalchemy as sa
from alembic import op


revision = "0015_add_average_asking_price"
down_revision = "0014_drop_fake_history"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("daily_prices", sa.Column("average_asking_price", sa.Integer(), nullable=True))


def downgrade() -> None:
    op.drop_column("daily_prices", "average_asking_price")
