"""アイカツ！アンコールのカード図鑑用テーブルを作る

鬼滅（cards）とは別ゲームなので、別テーブルにする。cards.konami_image_key
は一意必須・card_type は battle/support の CHECK があり、鬼滅専用の作りに
なっているため、同じテーブルへ無理に押し込まない。画像の持ち方（本体を
自前DBに置き、見に来た人には公式サーバーを叩かせない）は card_images と
同じ考え方を踏襲する。

Revision ID: 0020_add_aikatsu_cards
Revises: 0019_add_listed_at
"""

import sqlalchemy as sa
from alembic import op


revision = "0020_add_aikatsu_cards"
down_revision = "0019_add_listed_at"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "aikatsu_cards",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        # 公式サイトの画像ファイル名そのもの（例: "E1-01_PR"）。カードごとに一意で、
        # 自動取得できる自然キー。鬼滅の konami_image_key に相当する
        sa.Column("official_code", sa.String(64), nullable=False, unique=True),
        # official_code を "-" "_" で分けたもの。並び替え・絞り込みに使う
        sa.Column("series_code", sa.String(16)),  # 例: "E1"
        sa.Column("card_number", sa.String(16)),  # 例: "01"
        # official_codeの末尾（例: "PR"）。意味づけ（レアリティ等）が未確認の
        # うちは、そのまま生の記号として持つ
        sa.Column("code_suffix", sa.String(16)),
        sa.Column("image_front_url", sa.Text()),
        sa.Column("image_back_url", sa.Text()),
        sa.Column("official_url", sa.Text()),
        # 手入力で埋める（公式サイトのHTMLにカード名・アイドル名などの文字が無いため）
        sa.Column("name", sa.String(128)),
        sa.Column("idol_name", sa.String(64)),
        sa.Column("rarity", sa.String(16)),
        sa.Column("is_parallel", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column(
            "first_seen_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column(
            "last_seen_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
    )
    op.create_index("ix_aikatsu_cards_series_code", "aikatsu_cards", ["series_code"])

    op.create_table(
        "aikatsu_card_images",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column(
            "card_pk",
            sa.BigInteger(),
            sa.ForeignKey("aikatsu_cards.id", ondelete="CASCADE"),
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
        sa.UniqueConstraint(
            "card_pk", "side", "variant", name="uq_aikatsu_card_images_card_side_variant"
        ),
        sa.CheckConstraint("side in ('front', 'back')", name="ck_aikatsu_card_images_side"),
        sa.CheckConstraint("variant in ('thumb', 'large')", name="ck_aikatsu_card_images_variant"),
    )


def downgrade() -> None:
    op.drop_table("aikatsu_card_images")
    op.drop_index("ix_aikatsu_cards_series_code", table_name="aikatsu_cards")
    op.drop_table("aikatsu_cards")
