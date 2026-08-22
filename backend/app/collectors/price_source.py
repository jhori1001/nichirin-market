"""成約価格の取得ソース抽象（設計書 5.2 / 10.0）。

■ なぜ抽象化するのか
メルカリの成約価格は自動取得できない。検索結果HTMLに価格が含まれず（空スケルトンのみ）、
実データを返す /v1/ /v2/ の内部APIは robots.txt が明示的に Disallow している。
迂回はしない方針なので、価格の入り口を差し替え可能にしてある。

判定・外れ値除去・相場計算・グラフ・ランキング・通知はすべて RawItem に対して動くため、
ソースを1つ実装すれば下流はそのまま動く。

MVP で使うのは ManualCsvSource（自分で見た成約価格をCSVで投入する）。
将来、規約内で相場データを提供する事業者と契約したら LicensedApiSource を足す。
"""

from __future__ import annotations

import csv
import dataclasses
import datetime as dt
import hashlib
import logging
from abc import ABC, abstractmethod
from pathlib import Path
from typing import Any

from app.services import normalize

logger = logging.getLogger(__name__)

CSV_ENCODING = "utf-8-sig"

SALES_CSV_COLUMNS = [
    "card_id",        # 必須: A01-001
    "price",          # 必須: 1280（カンマ・円記号は除去される）
    "sold_at",        # 任意: 2026-08-20 もしくは 2026-08-20T12:34:56
    "title",          # 任意だが判定精度に直結するので入れることを推奨
    "description",    # 任意
    "url",            # 任意
    "external_id",    # 任意: 空なら内容から自動生成する
    "image_url",      # 任意
    "item_condition",  # 任意
]


@dataclasses.dataclass
class RawItem:
    """ソースに依存しない1商品。"""

    external_id: str
    price: int
    title: str | None = None
    description: str | None = None
    url: str | None = None
    image_url: str | None = None
    sold_at: dt.datetime | None = None
    item_condition: str | None = None
    raw: dict[str, Any] = dataclasses.field(default_factory=dict)


class PriceSource(ABC):
    """成約価格ソースの共通インタフェース。"""

    source_code: str

    @abstractmethod
    def fetch_sold_items(self, card: Any, limit: int) -> list[RawItem]:
        """対象カードの売却済み商品を新しい順に返す。

        「検索結果 limit 件」ではなく「遡って集めた候補 limit 件」を返す。
        セット品などの除外は呼び出し側（matching）が行う。
        """
        raise NotImplementedError


# ---------------------------------------------------------------- 補助


def parse_price(value: str | int | None) -> int | None:
    """'1,280円' / '¥1280' / 1280 → 1280"""
    if value is None or value == "":
        return None
    if isinstance(value, int):
        return value
    text = normalize.nfkc(str(value))
    digits = "".join(ch for ch in text if ch.isdigit())
    return int(digits) if digits else None


def parse_datetime(value: str | None) -> dt.datetime | None:
    """よくある日付表記を datetime に。失敗したら None。"""
    if not value:
        return None
    text = normalize.nfkc(str(value)).strip().replace("/", "-")
    formats = (
        "%Y-%m-%dT%H:%M:%S",
        "%Y-%m-%d %H:%M:%S",
        "%Y-%m-%d %H:%M",
        "%Y-%m-%d",
        "%Y-%m",
    )
    for fmt in formats:
        try:
            parsed = dt.datetime.strptime(text, fmt)
        except ValueError:
            continue
        return parsed.replace(tzinfo=dt.timezone.utc)
    logger.warning("日付を解釈できませんでした: %s", value)
    return None


def synthesize_external_id(card_id: str, title: str | None, price: int, sold_at: str | None) -> str:
    """external_id 未指定のときの安定ID。同じ行を2回入れても重複登録されない。"""
    seed = f"{card_id}|{title or ''}|{price}|{sold_at or ''}"
    return hashlib.sha1(seed.encode("utf-8")).hexdigest()[:32]


# ---------------------------------------------------------------- 実装


class ManualCsvSource(PriceSource):
    """自分で調べた成約価格をCSVから読み込むソース（MVP）。

    CSVは card_id 単位でまとめて持ち、fetch_sold_items で該当行だけを返す。
    """

    source_code = "manual"

    def __init__(self, csv_path: str | Path) -> None:
        self.csv_path = Path(csv_path)
        self._by_card: dict[str, list[RawItem]] = {}
        self.skipped_rows: list[str] = []
        self._load()

    def _load(self) -> None:
        if not self.csv_path.exists():
            raise FileNotFoundError(f"CSVが見つかりません: {self.csv_path}")

        with self.csv_path.open("r", newline="", encoding=CSV_ENCODING) as fp:
            reader = csv.DictReader(fp)
            if reader.fieldnames is None or "card_id" not in reader.fieldnames:
                raise ValueError("CSV に card_id 列がありません")

            for line_no, row in enumerate(reader, start=2):
                card_id = normalize.canonical_card_id(row.get("card_id"))
                price = parse_price(row.get("price"))
                if not card_id:
                    self.skipped_rows.append(f"{line_no}行目: card_id を解釈できません")
                    continue
                if price is None or price <= 0:
                    self.skipped_rows.append(f"{line_no}行目: price を解釈できません")
                    continue

                raw_sold_at = (row.get("sold_at") or "").strip()
                external_id = (row.get("external_id") or "").strip() or synthesize_external_id(
                    card_id, row.get("title"), price, raw_sold_at
                )
                item = RawItem(
                    external_id=external_id,
                    price=price,
                    title=(row.get("title") or "").strip() or None,
                    description=(row.get("description") or "").strip() or None,
                    url=(row.get("url") or "").strip() or None,
                    image_url=(row.get("image_url") or "").strip() or None,
                    sold_at=parse_datetime(raw_sold_at),
                    item_condition=(row.get("item_condition") or "").strip() or None,
                    raw={"source_row": line_no, "csv": str(self.csv_path.name)},
                )
                self._by_card.setdefault(card_id, []).append(item)

        for items in self._by_card.values():
            # sold_at がある商品を新しい順に。日付不明はいちばん後ろ。
            items.sort(
                key=lambda i: (i.sold_at is not None, i.sold_at or dt.datetime.min),
                reverse=True,
            )

        logger.info(
            "CSV読み込み: %d カード / %d 商品 / スキップ %d 行",
            len(self._by_card),
            sum(len(v) for v in self._by_card.values()),
            len(self.skipped_rows),
        )

    @property
    def card_ids(self) -> set[str]:
        return set(self._by_card)

    def fetch_sold_items(self, card: Any, limit: int) -> list[RawItem]:
        card_id = normalize.canonical_card_id(getattr(card, "card_id", None))
        if not card_id:
            return []
        return self._by_card.get(card_id, [])[:limit]


SOURCES: dict[str, type[PriceSource]] = {
    ManualCsvSource.source_code: ManualCsvSource,
}
