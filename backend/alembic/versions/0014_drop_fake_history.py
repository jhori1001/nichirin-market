"""作り物になっていた8月分の相場を消す

相場の計算は、その日の窓に取引が足りないとき「日付を問わない」計算に
落ちる（_adopted_prices_any_date）。この落とし方は今日の相場を出す分には
妥当だが、過去の日付に対して使うと、その日より後に記録された取引まで
混ぜてしまう。

判定ルールを変えたあとに過去14日ぶんを計算し直そうとして、
8/28〜8/31 の4日ぶんが「後から記録された取引で作った相場」として
入ってしまった。グラフの左端が実際には無かった値で埋まるので消す。

元データ（sale_listings）は触らない。消すのは計算結果だけで、
必要なら今日ぶんはいつでも計算し直せる。

Revision ID: 0014_drop_fake_history
Revises: 0013_drop_good
"""

from alembic import op


revision = "0014_drop_fake_history"
down_revision = "0013_drop_good"
branch_labels = None
depends_on = None

# 追跡を始めて最初に相場を保存した日
FIRST_REAL_DATE = "2026-09-01"


def upgrade() -> None:
    op.execute(f"delete from daily_prices where date < date '{FIRST_REAL_DATE}'")


def downgrade() -> None:
    # 消した行は作り物なので、戻す意味がない
    pass
