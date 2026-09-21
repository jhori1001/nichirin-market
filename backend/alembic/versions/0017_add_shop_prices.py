"""カードショップの販売価格を持つテーブルを作る

相場が出せないカード（出品が少ない C・R・SR）に、店の販売価格を
「ショップ参考価格」として出すため。フリマの相場とは別の物差しなので、
daily_prices には混ぜず、別の表に置く。

Revision ID: 0017_add_shop_prices
Revises: 0016_add_card_images
"""

import sqlalchemy as sa
from alembic import op


revision = "0017_add_shop_prices"
down_revision = "0016_add_card_images"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "shop_prices",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column(
            "card_pk",
            sa.BigInteger(),
            sa.ForeignKey("cards.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("shop", sa.String(32), nullable=False),
        sa.Column("date", sa.Date(), nullable=False),
        sa.Column("price", sa.Integer(), nullable=False),
        sa.Column("stock", sa.Integer()),
        sa.Column("url", sa.Text()),
        sa.Column(
            "fetched_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.UniqueConstraint("card_pk", "shop", "date", name="uq_shop_prices_card_shop_date"),
    )
    op.create_index("ix_shop_prices_date", "shop_prices", ["date"])


def downgrade() -> None:
    op.drop_index("ix_shop_prices_date", table_name="shop_prices")
    op.drop_table("shop_prices")
