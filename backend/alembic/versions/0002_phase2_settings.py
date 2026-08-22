"""Phase 2 で追加した設定値のシード

Revision ID: 0002_phase2_settings
Revises: 0001_initial
Create Date: 2026-08-21
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0002_phase2_settings"
down_revision = "0001_initial"
branch_labels = None
depends_on = None

SETTING_SEEDS = [
    (
        "matching.rarity_mismatch_excludes",
        "true",
        "商品側に UR/SR の表記があり、対象カードのレアリティと違う場合に即除外するか",
    ),
    (
        "pricing.default_source",
        '"manual"',
        "相場計算の既定ソース。将来ソースを増やしたらここを切り替える",
    ),
]

KEYS = [key for key, _, _ in SETTING_SEEDS]


def upgrade() -> None:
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
    conn = op.get_bind()
    conn.execute(
        sa.text("DELETE FROM app_settings WHERE key = ANY(:keys)"),
        {"keys": KEYS},
    )
