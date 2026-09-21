"""取得の記録（shop_fetch_logs）を上書きする条件の SQL を確かめる。

PostgreSQL に繋がない環境でも動くよう、SQL の文字列をコンパイルして中身を見る。
確かめたいのは「成功した日を、あとから来た失敗した取得で上書きしない」こと。
"""

import datetime as dt

from sqlalchemy.dialects import postgresql

from app.jobs import fetch_shop_prices as job
from app.models import ShopFetchLog


class _Recorder:
    def __init__(self):
        self.stmts = []

    def execute(self, stmt):
        self.stmts.append(stmt)


def _sql(complete: bool) -> str:
    db = _Recorder()
    job._log_fetch(db, dt.date(2026, 9, 21), complete=complete, items=120, in_stock=120)
    assert len(db.stmts) == 1
    return str(db.stmts[0].compile(dialect=postgresql.dialect()))


def test_同じ日の再取得は_上書きの文になる():
    sql = _sql(True)
    assert "ON CONFLICT ON CONSTRAINT uq_shop_fetch_logs_shop_date DO UPDATE" in sql


def test_成功した日を_失敗した取得で上書きしない条件が付く():
    sql = _sql(False)
    # 「新しい記録が成功」または「いまの記録が失敗」のときだけ更新する
    assert "WHERE excluded.complete IS true OR shop_fetch_logs.complete IS false" in sql.replace("\n", " ")


def test_成功の記録は_あとで失敗で消えず_失敗の記録は成功で直る():
    sql = _sql(True).replace("\n", " ")
    # complete は OR で更新する（一度 true になったら false に戻らない）
    assert "complete=(shop_fetch_logs.complete OR excluded.complete)" in sql.replace(" = ", "=")


def test_モデルの一意制約が_店と日付():
    names = {c.name for c in ShopFetchLog.__table__.constraints if c.name}
    assert "uq_shop_fetch_logs_shop_date" in names
