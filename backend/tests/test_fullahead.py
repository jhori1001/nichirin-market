"""フルアヘッドの一覧ページの読み取り。

実物のページを小さくしたものを使う（ネットワークには出ない）。
"""

from app.collectors import fullahead

ITEM = """
    <div>
      <a href="/shopdetail/000000070528/kynbs/page1/order/">
        <span class="itemImg">
          <img src="https://example.invalid/a.jpg" alt="A02-001 竈門炭治郎 UR">
        </span>
        <span class="itemName">{name}</span>
      </a>
      <span class="itemPrice">
        <strong>{price}</strong>&nbsp;(税込)

        <br><span class="M_item-stock-smallstock M_category-smallstock">{stock}</span>

      </span>
      <div class="item-add-basket">
      </div>
    </div>
"""


def page(*items: str) -> str:
    return "<html><body>" + "".join(items) + "</body></html>"


def item(name="A02-001 竈門炭治郎 UR", price="880円", stock="残りあと3個"):
    return ITEM.format(name=name, price=price, stock=stock)


def test_番号と価格と在庫とリンクを読む():
    got = fullahead.parse_page(page(item()))
    assert len(got) == 1
    x = got[0]
    assert x.card_id == "A02-001"
    assert x.title == "竈門炭治郎 UR"
    assert x.price == 880
    assert x.stock == 3
    assert x.url == "https://pt-fullahead.com/shopdetail/000000070528/kynbs/page1/order/"


def test_桁区切りの価格を読む():
    got = fullahead.parse_page(page(item(name="A01-008 冨岡義勇 UR＊", price="17,800円")))
    assert got[0].price == 17800


def test_カード番号の無い商品は飛ばす():
    got = fullahead.parse_page(page(item(name="カードスリーブ 竈門炭治郎", price="500円"), item()))
    assert [g.card_id for g in got] == ["A02-001"]


def test_価格が読めない商品は飛ばす():
    got = fullahead.parse_page(page(item(price="お問い合わせ"), item()))
    assert len(got) == 1


def test_在庫の数字が無ければ_不明として持つ():
    got = fullahead.parse_page(page(item(stock="在庫あり")))
    assert got[0].stock is None


def test_商品が無いページは空():
    assert fullahead.parse_page("<html><body>ただの文章</body></html>") == []
