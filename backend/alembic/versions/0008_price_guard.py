"""桁違いの価格を落とす設定と、複数キャラまとめ売りの重みを追加

■ 桁違いの価格
IQR法は「外れ値は少数」という前提で成り立っている。高額カードとの
抱き合わせが何件も混ざると四分位そのものが持ち上がり、除去が効かない。

実測（完美品・採用のみ）:
  SR  286件  300 〜 49,500円  中央値 538   ← 90倍の開き
  UR 1119件  380 〜 47,500円  中央値 1,222

中央値の6倍を超える／下回るものを、通常の除去の前に落とす。

■ 複数キャラまとめ売り
「UR 炭治郎 禰豆子 伊之助 善逸 義勇 しのぶ」のように、セットとも
枚数とも書かずに複数枚を売る出品が1枚として採用されていた。
他カードのキャラ名が2つ以上並んでいれば除外する。

Revision ID: 0008_price_guard
Revises: 0007_restore_window_30days
"""

from alembic import op
import sqlalchemy as sa


revision = "0008_price_guard"
down_revision = "0007_restore_window_30days"
branch_labels = None
depends_on = None

NEW_SETTINGS = [
    (
        "pricing.hard_ratio",
        "6.0",
        "中央値のこの倍率を超える／下回る価格は、外れ値除去の前に落とす",
    ),
]


def upgrade() -> None:
    for key, value, description in NEW_SETTINGS:
        op.execute(
            sa.text(
                "insert into app_settings (key, value, description) "
                "values (:key, cast(:value as jsonb), :description) "
                "on conflict (key) do nothing"
            ).bindparams(key=key, value=value, description=description)
        )

    # 判定の重みに other_names を足す（既存の値を壊さないよう項目だけ追加）
    op.execute(
        sa.text(
            "update app_settings "
            "   set value = value || '{\"other_names\": -100}'::jsonb, "
            "       updated_at = now() "
            " where key = 'matching.weights' "
            "   and not (value ? 'other_names')"
        )
    )


def downgrade() -> None:
    for key, _v, _d in NEW_SETTINGS:
        op.execute(sa.text("delete from app_settings where key = :key").bindparams(key=key))
    op.execute(
        sa.text(
            "update app_settings set value = value - 'other_names', updated_at = now() "
            " where key = 'matching.weights'"
        )
    )
