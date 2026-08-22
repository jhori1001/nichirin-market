"""Yahoo!フリマの出品追跡用カラムと設定値

Revision ID: 0003_listing_tracking
Revises: 0002_phase2_settings
Create Date: 2026-08-22

Yahoo!フリマは robots.txt で「売却済みだけの検索」(/search/*?*sold=) を禁止しているため、
販売中を毎日記録し、消えた出品を個別ページで確認して売却済みを確定させる方式をとる。
そのための状態カラムを sale_listings に足し、
成約が溜まるまでの目安として daily_prices に「販売中の最安値」を持たせる。
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0003_listing_tracking"
down_revision = "0002_phase2_settings"
branch_labels = None
depends_on = None

SETTING_SEEDS = [
    ("crawl.yahoo_flea.interval_sec", "3.0", "Yahoo!フリマへのリクエスト間隔（秒）"),
    ("tracking.max_pages", "3", "1カードあたり検索を何ページまで辿るか（1ページ100件）"),
    (
        "tracking.resolve_batch_size",
        "120",
        "1回の確認処理で個別ページを見に行く上限件数（相手サイトへの負荷を抑えるため）",
    ),
    (
        "tracking.stale_hours",
        "20",
        "最後に検索で見えてから何時間経った出品を「消えた」とみなすか",
    ),
]

KEYS = [k for k, _, _ in SETTING_SEEDS]


def upgrade() -> None:
    op.add_column(
        "sale_listings",
        sa.Column("listing_status", sa.String(length=16), server_default="unknown", nullable=False),
    )
    op.add_column("sale_listings", sa.Column("raw_status", sa.String(length=32), nullable=True))
    op.add_column(
        "sale_listings", sa.Column("first_seen_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.add_column(
        "sale_listings", sa.Column("last_seen_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.add_column(
        "sale_listings", sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.create_index(
        "ix_sale_listings_tracking",
        "sale_listings",
        ["source", "listing_status", "last_seen_at"],
    )

    # 既定ソースが mercari から yahoo_flea に変わったので、列の既定値も揃える
    op.alter_column("daily_prices", "source", server_default="yahoo_flea")
    op.add_column("daily_prices", sa.Column("lowest_asking_price", sa.Integer(), nullable=True))
    op.add_column(
        "daily_prices",
        sa.Column("asking_count", sa.Integer(), server_default="0", nullable=False),
    )

    conn = op.get_bind()

    # 既存の手入力データ（CSV取り込み）は「売却済み」として入れてあるので、その状態に揃える
    conn.execute(
        sa.text("UPDATE sale_listings SET listing_status = 'sold' WHERE source = 'manual'")
    )

    for key, value_json, description in SETTING_SEEDS:
        conn.execute(
            sa.text(
                "INSERT INTO app_settings (key, value, description) "
                "VALUES (:key, CAST(:value AS jsonb), :description) "
                "ON CONFLICT (key) DO NOTHING"
            ),
            {"key": key, "value": value_json, "description": description},
        )

    # 既定の相場ソースを Yahoo!フリマ に切り替える
    conn.execute(
        sa.text(
            "UPDATE app_settings SET value = CAST('\"yahoo_flea\"' AS jsonb) "
            "WHERE key = 'pricing.default_source'"
        )
    )


def downgrade() -> None:
    conn = op.get_bind()
    conn.execute(sa.text("DELETE FROM app_settings WHERE key = ANY(:keys)"), {"keys": KEYS})
    conn.execute(
        sa.text(
            "UPDATE app_settings SET value = CAST('\"manual\"' AS jsonb) "
            "WHERE key = 'pricing.default_source'"
        )
    )
    op.alter_column("daily_prices", "source", server_default="mercari")
    op.drop_column("daily_prices", "asking_count")
    op.drop_column("daily_prices", "lowest_asking_price")
    op.drop_index("ix_sale_listings_tracking", table_name="sale_listings")
    op.drop_column("sale_listings", "resolved_at")
    op.drop_column("sale_listings", "last_seen_at")
    op.drop_column("sale_listings", "first_seen_at")
    op.drop_column("sale_listings", "raw_status")
    op.drop_column("sale_listings", "listing_status")
