"""状態を「完美品／美品／傷あり」の3段階にする

これまでは完美品（new/used10/used20）と傷あり（used40以降）の2段階だった。
買う人が絞り込めるよう、真ん中を「美品」として切り出す。

    完美品  new    新品、未使用
            used10 未使用に近い
    美品    used20 目立った傷や汚れなし
    傷あり  used40 やや傷や汚れあり
            used60 傷や汚れあり
            used80 全体的に状態が悪い

「未使用に近い」を完美品側に置いたのは、成約価格が
new 8,250 / used10 8,500 / used20 8,000（UR パラレル・中央値）で
新品と変わらないため。設定値なので後から動かせる。

保存済みの出品にも新しい分類を付け直す。付け直さないと、
今日より前の分だけ used20 が完美品のまま残ってしまう。

Revision ID: 0012_condition_good
Revises: 0011_revert_outliers
"""

from alembic import op
import sqlalchemy as sa


revision = "0012_condition_good"
down_revision = "0011_revert_outliers"
branch_labels = None
depends_on = None


def _set(key: str, value: str) -> None:
    op.execute(
        sa.text(
            "insert into app_settings (key, value, updated_at) "
            "values (:key, cast(:value as jsonb), now()) "
            "on conflict (key) do update set value = excluded.value, updated_at = now()"
        ).bindparams(key=key, value=value)
    )


def upgrade() -> None:
    _set("condition.mint_grades", '["new", "used10"]')
    _set("condition.good_grades", '["used20"]')
    op.execute(
        "update sale_listings set condition_grade = 'good' where item_condition = 'used20'"
    )


def downgrade() -> None:
    _set("condition.mint_grades", '["new", "used10", "used20"]')
    op.execute("delete from app_settings where key = 'condition.good_grades'")
    op.execute(
        "update sale_listings set condition_grade = 'mint' where condition_grade = 'good'"
    )
