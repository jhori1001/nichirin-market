"""状態の3段階をやめ、「美品／傷あり」の2段階に戻す

0012 で「完美品（new/used10）」と「美品（used20）」に分けたが、
成約価格に差が無かったため1つにまとめる。

    UR パラレル 中央値  new 8,250 / used10 8,500 / used20 8,000
    UR         中央値  new   999 / used10 1,100 / used20 1,000

差が4%以内で、分けると1区分あたりの件数が半分になる。件数が3件未満の
カードは相場を出さない設定なので、「データがありません」が増えるほうの
害が大きい。残すのは「美品」で、完美品という区分は無くす。

内部の区分名は mint のままにしてある。0012 の前と同じ中身に戻るので、
daily_prices に貯めた履歴がそのまま使え、グラフに段差が出ない。

Revision ID: 0013_drop_good
Revises: 0012_condition_good
"""

from alembic import op
import sqlalchemy as sa


revision = "0013_drop_good"
down_revision = "0012_condition_good"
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
    _set("condition.mint_grades", '["new", "used10", "used20"]')
    op.execute("delete from app_settings where key = 'condition.good_grades'")
    op.execute("update sale_listings set condition_grade = 'mint' where condition_grade = 'good'")
    # 0012 のあとに日次更新が走っていれば good の相場が残るので、消しておく
    op.execute("delete from daily_prices where condition_grade = 'good'")


def downgrade() -> None:
    _set("condition.mint_grades", '["new", "used10"]')
    _set("condition.good_grades", '["used20"]')
    op.execute("update sale_listings set condition_grade = 'good' where item_condition = 'used20'")
