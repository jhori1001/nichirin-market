"""成約日の確度と、相場計算の期間指定を追加する

これまで検索結果で「売却済み」と分かった出品には、実際に売れた日ではなく
「こちらが見つけた日時」を sold_at に入れていた。そのため初回実行時に
過去数か月ぶんの成約が全部同じ日付で刻まれ、期間で絞ることができなかった。

- sale_listings.sold_at_confirmed
    その sold_at が本物か（商品ページの更新日、または販売中→売却の観測）を示す。
    False のものは推定値なので、期間を区切った集計から除く。
- daily_prices.window_days
    その日の相場を何日ぶんの成約から計算したか。画面に「過去30日」と出すため。

Revision ID: 0005_sold_date_window
Revises: 0004_condition_grade
"""

from alembic import op
import sqlalchemy as sa


revision = "0005_sold_date_window"
down_revision = "0004_condition_grade"
branch_labels = None
depends_on = None


NEW_SETTINGS = [
    (
        "pricing.window_days",
        "30",
        "相場計算に使う期間（日）。この期間内の成約だけで中央値を出す",
    ),
    (
        "pricing.window_days_fallback",
        "90",
        "上の期間で件数が足りないときに広げる期間（日）",
    ),
    (
        "pricing.min_samples_window",
        "5",
        "既定の期間で相場を出すのに必要な最小件数。下回ったら期間を広げる",
    ),
    (
        "pricing.min_samples_publish",
        "3",
        "これ未満の件数では相場を出さない（参考値としても表示しない）",
    ),
]


def upgrade() -> None:
    op.add_column(
        "sale_listings",
        sa.Column(
            "sold_at_confirmed",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
    )
    # 期間で絞るときに毎回 sold_at を見るので索引を張る
    op.create_index(
        "ix_sale_listings_sold_at",
        "sale_listings",
        ["card_pk", "source", "sold_at"],
    )

    op.add_column("daily_prices", sa.Column("window_days", sa.Integer(), nullable=True))

    # resolve_stale が商品ページの更新日を入れたものは、既に本物なので確定扱いにする。
    # 検索結果から拾ったもの（resolved_at が NULL）は発見日が入っているので False のまま。
    op.execute(
        """
        update sale_listings
           set sold_at_confirmed = true
         where sold_at is not null
           and resolved_at is not null
        """
    )

    settings = sa.table(
        "app_settings",
        sa.column("key", sa.String),
        sa.column("value", sa.JSON),
        sa.column("description", sa.Text),
    )
    for key, value, description in NEW_SETTINGS:
        op.execute(
            sa.text(
                "insert into app_settings (key, value, description) "
                "values (:key, cast(:value as jsonb), :description) "
                "on conflict (key) do nothing"
            ).bindparams(key=key, value=value, description=description)
        )


def downgrade() -> None:
    for key, _value, _description in NEW_SETTINGS:
        op.execute(sa.text("delete from app_settings where key = :key").bindparams(key=key))
    op.drop_column("daily_prices", "window_days")
    op.drop_index("ix_sale_listings_sold_at", table_name="sale_listings")
    op.drop_column("sale_listings", "sold_at_confirmed")
