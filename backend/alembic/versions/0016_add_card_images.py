"""カード画像を自前で持つテーブルを作る

画面から KONAMI 公式の画像URLを直接参照するのをやめる。
見に来た人のブラウザが毎回公式のサーバーから元画像を取っていて、
アクセスが増えるほど公式の通信量を使ってしまうため。

Revision ID: 0016_add_card_images
Revises: 0015_add_average_asking_price
"""

import sqlalchemy as sa
from alembic import op


revision = "0016_add_card_images"
down_revision = "0015_add_average_asking_price"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "card_images",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column(
            "card_pk",
            sa.BigInteger(),
            sa.ForeignKey("cards.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("side", sa.String(8), nullable=False),
        sa.Column("variant", sa.String(8), nullable=False),
        sa.Column("content_type", sa.String(32), nullable=False, server_default="image/webp"),
        sa.Column("data", sa.LargeBinary(), nullable=False),
        sa.Column("width", sa.Integer(), nullable=False),
        sa.Column("height", sa.Integer(), nullable=False),
        sa.Column("byte_size", sa.Integer(), nullable=False),
        sa.Column("sha256", sa.String(64), nullable=False),
        sa.Column("source_url", sa.Text()),
        sa.Column("source_last_modified", sa.DateTime(timezone=True)),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.UniqueConstraint("card_pk", "side", "variant", name="uq_card_images_card_side_variant"),
        sa.CheckConstraint("side in ('front', 'back')", name="ck_card_images_side"),
        sa.CheckConstraint("variant in ('thumb', 'large')", name="ck_card_images_variant"),
    )


def downgrade() -> None:
    op.drop_table("card_images")
