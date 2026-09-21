"""出品の出品日時（listed_at）を持つ

販売中の平均に、1〜2か月前から売れ残っている出品が混ざって、相場がぶれていた。
売れ残りは強気の値付けのまま放置されがちで、実際の相場より高い。
検索結果には出品日時（openTime）が入っているが、これまで保存していなかった。

Revision ID: 0019_add_listed_at
Revises: 0018_add_shop_fetch_logs
"""

import sqlalchemy as sa
from alembic import op


revision = "0019_add_listed_at"
down_revision = "0018_add_shop_fetch_logs"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "sale_listings",
        sa.Column("listed_at", sa.DateTime(timezone=True), nullable=True),
    )
    # 販売中の出品を、出品日で絞って読むことが増える
    op.create_index(
        "ix_sale_listings_listed_at",
        "sale_listings",
        ["source", "listing_status", "listed_at"],
    )


def downgrade() -> None:
    op.drop_index("ix_sale_listings_listed_at", table_name="sale_listings")
    op.drop_column("sale_listings", "listed_at")
