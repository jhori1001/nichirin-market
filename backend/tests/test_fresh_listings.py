"""販売中の出品を「出品から30日以内」に限る条件。

1〜2か月前から売れ残っている出品は、強気の値付けのまま放置されがちで、
販売中の平均を持ち上げる（通常UR 竈門炭治郎で 6,500円・5,990円 が
最近の出品 900〜1,500円 の平均を押し上げていた）。
"""

import datetime as dt

from sqlalchemy.dialects import postgresql

from app.services import daily_pricing


def _where() -> str:
    now = dt.datetime(2026, 9, 21, 12, 0, tzinfo=dt.timezone.utc)
    return str(
        daily_pricing._fresh(now).compile(
            dialect=postgresql.dialect(), compile_kwargs={"literal_binds": True}
        )
    ).replace("\n", " ")


def test_30日を境目にする():
    assert daily_pricing.MAX_LISTING_AGE_DAYS == 30
    # 2026-09-21 の30日前は 2026-08-22
    assert "2026-08-22" in _where()


def test_出品日が不明な出品は外さない():
    """日付が取れていないだけで、相場から消えてはいけない。"""
    assert "listed_at IS NULL" in _where()


def test_出品日が境目以降なら残す():
    assert "listed_at >=" in _where()


def test_販売中の平均_最安値_出品数の3つが同じ条件を使う():
    """3つとも、全カードぶんを1回で読む _bulk_asking_rows の結果だけを見る。

    以前は _asking_prices / _asking_stats がそれぞれ独自に _fresh() 付きの
    クエリを投げていて、条件がずれる余地があった。いまは _bulk_asking_rows が
    唯一の入り口で、そちらが _fresh() を使っていることだけ確認すればよい。
    """
    import inspect

    assert "_fresh(" in inspect.getsource(daily_pricing._bulk_asking_rows)
    for fn in (daily_pricing._asking_prices, daily_pricing._asking_stats):
        params = list(inspect.signature(fn).parameters)
        assert params[0] == "rows", fn.__name__
