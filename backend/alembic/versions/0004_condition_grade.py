"""カードの状態（完美品 / 傷あり）で相場を分ける

Revision ID: 0004_condition_grade
Revises: 0003_listing_tracking
Create Date: 2026-08-23

同じカードでも「新品」と「やや傷や汚れあり」では価格が大きく違うため、
1つの中央値に混ぜると実態とずれる。状態を分類する列を足し、
daily_prices を (カード, 日付, ソース, 状態) の単位で持つようにする。
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0004_condition_grade"
down_revision = "0003_listing_tracking"
branch_labels = None
depends_on = None

SETTING_SEEDS = [
    (
        "condition.mint_grades",
        '["new", "used10", "used20"]',
        "「完美品」として扱うYahoo!フリマの状態コード。これ以外の既知コードは「傷あり」になる",
    ),
]

KEYS = [k for k, _, _ in SETTING_SEEDS]


def upgrade() -> None:
    # ---- sale_listings ----
    op.add_column(
        "sale_listings",
        sa.Column("condition_grade", sa.String(length=16), server_default="unknown", nullable=False),
    )
    op.create_index(
        "ix_sale_listings_condition",
        "sale_listings",
        ["card_pk", "source", "listing_status", "condition_grade"],
    )

    # ---- daily_prices ----
    op.add_column(
        "daily_prices",
        sa.Column("condition_grade", sa.String(length=16), server_default="all", nullable=False),
    )
    op.drop_constraint("uq_daily_prices_card_date_source", "daily_prices", type_="unique")
    op.create_unique_constraint(
        "uq_daily_prices_card_date_source_cond",
        "daily_prices",
        ["card_pk", "date", "source", "condition_grade"],
    )

    conn = op.get_bind()

    # 既存の出品を状態コードから振り分ける（既定の線引き: used20 までが完美品）
    conn.execute(
        sa.text(
            """
            UPDATE sale_listings SET condition_grade = CASE
                WHEN lower(item_condition) IN ('new', 'used10', 'used20') THEN 'mint'
                WHEN lower(item_condition) IN ('used40', 'used60', 'used80') THEN 'damaged'
                ELSE 'unknown'
            END
            """
        )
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


def downgrade() -> None:
    conn = op.get_bind()
    conn.execute(sa.text("DELETE FROM app_settings WHERE key = ANY(:keys)"), {"keys": KEYS})
    # 状態別の行を消してから一意制約を戻す
    conn.execute(sa.text("DELETE FROM daily_prices WHERE condition_grade <> 'all'"))
    op.drop_constraint("uq_daily_prices_card_date_source_cond", "daily_prices", type_="unique")
    op.create_unique_constraint(
        "uq_daily_prices_card_date_source",
        "daily_prices",
        ["card_pk", "date", "source"],
    )
    op.drop_column("daily_prices", "condition_grade")
    op.drop_index("ix_sale_listings_condition", table_name="sale_listings")
    op.drop_column("sale_listings", "condition_grade")
