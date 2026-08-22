"""正規化・トークン抽出の単体テスト。"""

from __future__ import annotations

import pytest

from app.services import normalize


@pytest.mark.parametrize(
    "raw,expected",
    [
        ("A01-001", "A01-001"),
        ("a01-001", "A01-001"),
        ("A01001", "A01-001"),
        ("A01 001", "A01-001"),
        ("Ａ０１－００１", "A01-001"),  # 全角
        ("", None),
        (None, None),
        ("炭治郎", None),
    ],
)
def test_canonical_card_id(raw, expected):
    assert normalize.canonical_card_id(raw) == expected


def test_extract_card_ids_finds_all():
    text = "日輪バトルスラッシュ A01-001 と A01-002、A01003 の3枚"
    assert normalize.extract_card_ids(text) == {"A01-001", "A01-002", "A01-003"}


def test_extract_card_ids_empty():
    assert normalize.extract_card_ids("竈門炭治郎 UR 美品") == set()


def test_extract_rarities():
    assert normalize.extract_rarities("A01-001 竈門炭治郎 UR") == {"UR"}
    assert normalize.extract_rarities("A01-010 SR 美品") == {"SR"}


def test_extract_rarities_ignores_embedded_letters():
    # CARD の C や 3R の R を拾わない
    assert normalize.extract_rarities("CARD 3R MODE") == set()


@pytest.mark.parametrize(
    "text,expected",
    [
        ("3枚セット", 3),
        ("1枚のみの出品です", 1),
        ("10 枚まとめ", 10),
        ("枚数不明", None),
        ("", None),
    ],
)
def test_extract_max_quantity(text, expected):
    assert normalize.extract_max_quantity(text) == expected


@pytest.mark.parametrize(
    "text,expected",
    [
        ("竈門炭治郎 パラレル", True),
        ("竈門炭治郎 UR＊", True),   # 全角アスタリスクはNFKCで半角化される
        ("竈門炭治郎 UR*", True),
        # ★ は出品者が装飾に使うのでパラレル扱いしない（実データで誤除外が出たため）
        ("竈門炭治郎 UR★", False),
        ("★鬼滅の刃★UR★UR★A01-001★竈門炭治郎★", False),
        ("竈門炭治郎 UR", False),
        ("", False),
    ],
)
def test_looks_parallel(text, expected):
    assert normalize.looks_parallel(text) is expected


def test_contains_name_ignores_separators():
    assert normalize.contains_name("竈門 炭治郎 UR", "竈門炭治郎") is True
    assert normalize.contains_name("我妻善逸 UR", "竈門炭治郎") is False
    assert normalize.contains_name("竈門炭治郎", None) is False
