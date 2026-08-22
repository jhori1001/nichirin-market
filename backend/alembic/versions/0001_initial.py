"""initial schema

Revision ID: 0001_initial
Revises:
Create Date: 2026-08-21
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0001_initial"
down_revision = None
branch_labels = None
depends_on = None

SETTING_SEEDS = [
    ("pricing.iqr_multiplier", "1.5", "IQR法の係数。大きいほど外れ値を残す"),
    ("pricing.median_lower_ratio", "0.5", "中央値のこの倍率未満は外れ値扱い"),
    ("pricing.median_upper_ratio", "2.0", "中央値のこの倍率超は外れ値扱い"),
    ("pricing.target_samples", "30", "相場計算で狙う有効サンプル数"),
    ("pricing.min_samples", "20", "信頼度『高』に必要な最小サンプル数"),
    ("pricing.max_scan_items", "120", "有効30件を集めるために遡る商品数の上限"),
    ("matching.score_threshold", "70", "この点数以上の商品だけを相場計算に採用する"),
    ("matching.image_enabled", "false", "pHashによる画像判定を使うか（Phase 7）"),
    (
        "matching.weights",
        '{"card_id": 60, "name": 20, "rarity": 10, "image": 20, "set": -50, '
        '"bulk": -50, "complete": -50, "deck": -30, "other_card_id": -100}',
        "商品判定スコアの重み",
    ),
    (
        "confidence.levels",
        '[{"min": 20, "label": "\\u9ad8"}, {"min": 10, "label": "\\u4e2d"}, '
        '{"min": 5, "label": "\\u4f4e"}, {"min": 1, "label": "\\u53c2\\u8003\\u4fa1\\u683c"}, '
        '{"min": 0, "label": "\\u76f8\\u5834\\u30c7\\u30fc\\u30bf\\u306a\\u3057"}]',
        "サンプル数から信頼度ラベルを決める閾値",
    ),
    ("crawl.konami.interval_sec", "3.0", "KONAMI公式へのリクエスト間隔（秒）"),
    ("crawl.surugaya.interval_sec", "30.0", "駿河屋へのリクエスト間隔（robots.txt Crawl-delay: 30）"),
    ("crawl.max_retries", "3", "リトライ回数"),
    ("crawl.timeout_sec", "20", "読み取りタイムアウト（秒）"),
]


def upgrade() -> None:
    # ---------------- cards ----------------
    op.create_table(
        "cards",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("konami_image_key", sa.String(length=32), nullable=False),
        sa.Column("konami_element_id", sa.String(length=32), nullable=True),
        sa.Column("card_type", sa.String(length=16), nullable=False),
        sa.Column("battle_type", sa.String(length=8), nullable=True),
        sa.Column("rarity", sa.String(length=16), nullable=True),
        sa.Column("series", sa.String(length=32), nullable=True),
        sa.Column("series_code", sa.String(length=16), nullable=True),
        sa.Column("image_front_url", sa.Text(), nullable=True),
        sa.Column("image_back_url", sa.Text(), nullable=True),
        sa.Column("official_url", sa.Text(), nullable=True),
        sa.Column("image_front_path", sa.Text(), nullable=True),
        sa.Column("image_back_path", sa.Text(), nullable=True),
        sa.Column("image_front_last_modified", sa.DateTime(timezone=True), nullable=True),
        sa.Column("image_back_last_modified", sa.DateTime(timezone=True), nullable=True),
        sa.Column("image_phash", sa.BigInteger(), nullable=True),
        sa.Column("card_id", sa.String(length=32), nullable=True),
        sa.Column("name", sa.String(length=128), nullable=True),
        sa.Column("is_parallel", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("search_keywords", sa.Text(), nullable=True),
        sa.Column("surugaya_url", sa.Text(), nullable=True),
        sa.Column("is_active", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        sa.Column("first_seen_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("last_seen_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("card_type IN ('battle','support')", name="ck_cards_card_type"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("konami_image_key"),
        sa.UniqueConstraint("card_id"),
    )
    op.create_index("ix_cards_card_id", "cards", ["card_id"])
    op.create_index("ix_cards_rarity", "cards", ["rarity"])
    op.create_index("ix_cards_series", "cards", ["series"])
    op.create_index("ix_cards_card_type", "cards", ["card_type"])
    op.create_index("ix_cards_is_active", "cards", ["is_active"])

    # ---------------- sale_listings ----------------
    op.create_table(
        "sale_listings",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("source", sa.String(length=16), nullable=False),
        sa.Column("external_id", sa.String(length=64), nullable=False),
        sa.Column("card_pk", sa.BigInteger(), nullable=True),
        sa.Column("url", sa.Text(), nullable=True),
        sa.Column("title", sa.Text(), nullable=True),
        sa.Column("description_excerpt", sa.Text(), nullable=True),
        sa.Column("price", sa.Integer(), nullable=False),
        sa.Column("currency", sa.String(length=8), server_default="JPY", nullable=False),
        sa.Column("sold_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("image_url", sa.Text(), nullable=True),
        sa.Column("image_phash", sa.BigInteger(), nullable=True),
        sa.Column("item_condition", sa.String(length=32), nullable=True),
        sa.Column("match_score", sa.Integer(), nullable=True),
        sa.Column("is_adopted", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("exclusion_reason", sa.String(length=64), nullable=True),
        sa.Column("collected_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("raw", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.ForeignKeyConstraint(["card_pk"], ["cards.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("source", "external_id", name="uq_sale_listings_source_external"),
    )
    op.create_index(
        "ix_sale_listings_card_adopted", "sale_listings", ["card_pk", "is_adopted", "sold_at"]
    )
    op.create_index("ix_sale_listings_source", "sale_listings", ["source"])

    # ---------------- daily_prices ----------------
    op.create_table(
        "daily_prices",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("card_pk", sa.BigInteger(), nullable=False),
        sa.Column("date", sa.Date(), nullable=False),
        sa.Column("source", sa.String(length=16), server_default="mercari", nullable=False),
        sa.Column("average_price", sa.Integer(), nullable=True),
        sa.Column("median_price", sa.Integer(), nullable=True),
        sa.Column("min_price", sa.Integer(), nullable=True),
        sa.Column("max_price", sa.Integer(), nullable=True),
        sa.Column("sample_count", sa.Integer(), server_default="0", nullable=False),
        sa.Column("excluded_count", sa.Integer(), server_default="0", nullable=False),
        sa.Column("confidence", sa.String(length=16), nullable=True),
        sa.Column("surugaya_buy_price", sa.Integer(), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(["card_pk"], ["cards.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("card_pk", "date", "source", name="uq_daily_prices_card_date_source"),
    )
    op.create_index("ix_daily_prices_date", "daily_prices", ["date"])

    # ---------------- buyback_prices ----------------
    op.create_table(
        "buyback_prices",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("card_pk", sa.BigInteger(), nullable=False),
        sa.Column("shop", sa.String(length=32), server_default="surugaya", nullable=False),
        sa.Column("date", sa.Date(), nullable=False),
        sa.Column("price", sa.Integer(), nullable=True),
        sa.Column("status", sa.String(length=24), nullable=False),
        sa.Column("url", sa.Text(), nullable=True),
        sa.Column("product_code", sa.String(length=64), nullable=True),
        sa.Column("fetched_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(["card_pk"], ["cards.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("card_pk", "shop", "date", name="uq_buyback_card_shop_date"),
    )
    op.create_index("ix_buyback_prices_date", "buyback_prices", ["date"])

    # ---------------- batches ----------------
    op.create_table(
        "batches",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("name", sa.String(length=64), nullable=False),
        sa.Column("status", sa.String(length=16), server_default="running", nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("stats", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("error", sa.Text(), nullable=True),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_batches_started_at", "batches", ["started_at"])

    # ---------------- crawl_logs ----------------
    op.create_table(
        "crawl_logs",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("batch_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("job_name", sa.String(length=64), nullable=False),
        sa.Column("card_pk", sa.BigInteger(), nullable=True),
        sa.Column("target_url", sa.Text(), nullable=True),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("http_status", sa.Integer(), nullable=True),
        sa.Column("message", sa.Text(), nullable=True),
        sa.Column("fetched_count", sa.Integer(), server_default="0", nullable=False),
        sa.Column("adopted_count", sa.Integer(), server_default="0", nullable=False),
        sa.Column("excluded_count", sa.Integer(), server_default="0", nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("duration_ms", sa.Integer(), nullable=True),
        sa.ForeignKeyConstraint(["batch_id"], ["batches.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["card_pk"], ["cards.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_crawl_logs_batch", "crawl_logs", ["batch_id"])
    op.create_index("ix_crawl_logs_status", "crawl_logs", ["status"])
    op.create_index("ix_crawl_logs_started_at", "crawl_logs", ["started_at"])

    # ---------------- app_settings ----------------
    op.create_table(
        "app_settings",
        sa.Column("key", sa.String(length=64), nullable=False),
        sa.Column("value", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.PrimaryKeyConstraint("key"),
    )

    # 設定値の初期投入
    conn = op.get_bind()
    for key, value_json, description in SETTING_SEEDS:
        conn.execute(
            sa.text(
                "INSERT INTO app_settings (key, value, description) "
                "VALUES (:key, CAST(:value AS jsonb), :description) "
                "ON CONFLICT (key) DO NOTHING"
            ),
            {"key": key, "value": value_json, "description": description},
        )


def downgrade() -> None:
    op.drop_table("app_settings")
    op.drop_index("ix_crawl_logs_started_at", table_name="crawl_logs")
    op.drop_index("ix_crawl_logs_status", table_name="crawl_logs")
    op.drop_index("ix_crawl_logs_batch", table_name="crawl_logs")
    op.drop_table("crawl_logs")
    op.drop_index("ix_batches_started_at", table_name="batches")
    op.drop_table("batches")
    op.drop_index("ix_buyback_prices_date", table_name="buyback_prices")
    op.drop_table("buyback_prices")
    op.drop_index("ix_daily_prices_date", table_name="daily_prices")
    op.drop_table("daily_prices")
    op.drop_index("ix_sale_listings_source", table_name="sale_listings")
    op.drop_index("ix_sale_listings_card_adopted", table_name="sale_listings")
    op.drop_table("sale_listings")
    for name in (
        "ix_cards_is_active",
        "ix_cards_card_type",
        "ix_cards_series",
        "ix_cards_rarity",
        "ix_cards_card_id",
    ):
        op.drop_index(name, table_name="cards")
    op.drop_table("cards")
