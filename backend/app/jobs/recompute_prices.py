"""保存済みの出品から、相場だけを計算し直す。

    python -m app.jobs.recompute_prices

判定ルールや外れ値の設定を変えたあと、Yahoo!フリマを見に行かずに
今日の相場だけを付け直すための道具。ネットワークには一切つながない。

track_yahoo_flea でも相場は計算されるが、あちらは検索から始まるので
13分ほどかかる。ルールを変えた直後に結果を見たいときはこちらを使う。

過去の日付は計算し直さない。相場の計算は、その日の窓に取引が足りないと
「日付を問わない」計算に落ちるため、過去日に対して使うと、その日より後に
記録された取引まで混ぜた作り物の相場ができてしまう（0014 で実際に消した）。
"""

from __future__ import annotations

import logging

from app.db import session_scope
from app.models import SaleSource
from app.services import daily_pricing

logger = logging.getLogger(__name__)


def main() -> None:
    logging.basicConfig(
        level=logging.INFO, format="%(asctime)s %(levelname)-5s [%(name)s] %(message)s"
    )

    with session_scope() as db:
        result = daily_pricing.compute_all(db, source_code=SaleSource.YAHOO_FLEA)
    logger.info(
        "%s: 相場あり %d枚 / 相場なし %d枚",
        result.target_date,
        result.with_price,
        result.without_price,
    )


if __name__ == "__main__":
    main()
