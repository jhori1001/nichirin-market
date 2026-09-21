"""ショップの価格を取った日ごとの記録を作る

shop_prices は「在庫があるカードの行」だけを積むので、行が無い日は
  ・在庫が無かった日
  ・取得に失敗した（最後まで読めなかった）日
のどちらなのか、あとから区別できない。

ショップ価格を将来グラフにするとき、線を途切れさせる理由が分からないと
困るので、1日1行「その日の取得が最後まで読めたか」を残す。
最後まで読めた日に行が無ければ、その日は在庫が無かった、と読める。

Revision ID: 0018_add_shop_fetch_logs
Revises: 0017_add_shop_prices
"""

import sqlalchemy as sa
from alembic import op


revision = "0018_add_shop_fetch_logs"
down_revision = "0017_add_shop_prices"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "shop_fetch_logs",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("shop", sa.String(32), nullable=False),
        sa.Column("date", sa.Date(), nullable=False),
        # 最後のページまで読めたか。false の日は「在庫が無い」とは言えない
        sa.Column("complete", sa.Boolean(), nullable=False),
        sa.Column("items", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("in_stock", sa.Integer(), nullable=False, server_default="0"),
        sa.Column(
            "fetched_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.UniqueConstraint("shop", "date", name="uq_shop_fetch_logs_shop_date"),
    )

    # すでにある日（2026-09-21 の取得）は、最後まで読めた日として記録しておく
    op.execute(
        """
        insert into shop_fetch_logs (shop, date, complete, items, in_stock)
        select shop, date, true, count(*), count(*) filter (where stock is null or stock > 0)
          from shop_prices
         group by shop, date
        """
    )


def downgrade() -> None:
    op.drop_table("shop_fetch_logs")
