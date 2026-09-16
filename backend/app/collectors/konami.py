"""KONAMI公式カードリストの収集（Phase 1）。

■ このサイトの構造（実測済み）
  - カード一覧は POST による**サーバサイド絞り込み**。
      POST /game/kimetsu/bslash/card/index.html
      body: card_type=battle|support / rare=UR|SR|R|C / battle=力|技|心 / part=1 / page=N
  - **HTMLにカードID・カード名・レアリティは1文字も存在しない。**
    取得できるのは <div class="cardset battle" id="wxd814"> の要素IDと、
    画像URL img.html?c=<32桁hash> だけ。文字はカード画像に焼き込まれている。

■ そこで採る戦略（ファセット交差法）
  絞り込みがサーバサイドなので、「rare=UR で返ってきた image_key の集合」＝
  「レアリティURのカード集合」になる。これを card_type / rarity / battle_type / part
  について総当たりすることで、**OCRなしで レアリティ・バトルタイプ・収録弾 を復元できる。**
  残る card_id と name だけを CSV 手入力（または将来OCR）で埋める。

  実測値: battle 45枚(UR11/SR8/R12/C14)、support 15枚(SR3/R6/C6)、力=15枚。
"""

from __future__ import annotations

import dataclasses
import datetime as dt
import logging
import re
from email.utils import parsedate_to_datetime
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from bs4 import BeautifulSoup

from app.collectors.http import CrawlError, PoliteClient
from app.config import settings

logger = logging.getLogger(__name__)

IMAGE_KEY_RE = re.compile(r"^[0-9a-f]{32}$")
FACET_ALL_VALUES = {"", "ALL", "-1"}


@dataclasses.dataclass
class CollectedCard:
    """1枚ぶんの収集結果。"""

    konami_image_key: str
    konami_element_id: str | None
    card_type: str
    image_front_url: str | None = None
    image_back_url: str | None = None
    official_url: str | None = None
    rarity: str | None = None
    battle_type: str | None = None
    series: str | None = None
    series_code: str | None = None


@dataclasses.dataclass
class Facets:
    parts: list[tuple[str, str]] = dataclasses.field(default_factory=list)   # (value, label)
    rarities: list[str] = dataclasses.field(default_factory=list)
    battle_types: list[str] = dataclasses.field(default_factory=list)


@dataclasses.dataclass
class ImageDownloadResult:
    path: str | None
    last_modified: dt.datetime | None
    skipped: bool
    http_status: int | None


class KonamiCollector:
    CARD_TYPES = ("battle", "support")
    MAX_PAGES = 50

    def __init__(self, client: PoliteClient | None = None) -> None:
        self._client = client or PoliteClient(min_interval_sec=settings.konami_interval_sec)
        self._owns_client = client is None
        # 画像は別ホスト(eacache.s.konaminet.jp)なので専用クライアントを使う
        self._image_client = PoliteClient(min_interval_sec=settings.konami_image_interval_sec)
        self.url = settings.konami_card_list_url
        self.request_count = 0

    # ------------------------------------------------------------------ 低レベル

    def _get(self) -> BeautifulSoup:
        response = self._client.get(self.url)
        self.request_count += 1
        return BeautifulSoup(response.text, "lxml")

    def _post(self, payload: dict[str, str]) -> BeautifulSoup:
        response = self._client.post(
            self.url, data=payload, headers={"Referer": self.url}
        )
        self.request_count += 1
        return BeautifulSoup(response.text, "lxml")

    @staticmethod
    def _image_key_from_url(url: str | None) -> str | None:
        if not url:
            return None
        key = parse_qs(urlparse(url).query).get("c", [None])[0]
        if key and IMAGE_KEY_RE.match(key):
            return key
        return None

    def _parse_entries(self, soup: BeautifulSoup) -> list[CollectedCard]:
        entries: list[CollectedCard] = []
        for node in soup.select("div.cardset"):
            classes = node.get("class") or []
            card_type = next((c for c in classes if c in self.CARD_TYPES), None)
            images = node.select("ul.card li img")
            front_url = images[0].get("src") if images else None
            back_url = images[-1].get("src") if len(images) > 1 else None
            image_key = self._image_key_from_url(front_url)
            if not image_key or not card_type:
                logger.warning("cardset を解釈できませんでした: id=%s", node.get("id"))
                continue
            element_id = node.get("id")
            entries.append(
                CollectedCard(
                    konami_image_key=image_key,
                    konami_element_id=element_id,
                    card_type=card_type,
                    image_front_url=front_url,
                    image_back_url=back_url,
                    official_url=f"{self.url}#{element_id}" if element_id else self.url,
                )
            )
        return entries

    @staticmethod
    def _parse_facets(soup: BeautifulSoup) -> Facets:
        """絞り込みselectの選択肢を読む。新弾・新レアリティが増えても自動追随する。"""

        def options(select_id: str) -> list[tuple[str, str]]:
            select = soup.select_one(f"select#{select_id}")
            if select is None:
                return []
            result: list[tuple[str, str]] = []
            for opt in select.select("option"):
                value = (opt.get("value") or "").strip()
                label = opt.get_text(strip=True)
                if value in FACET_ALL_VALUES:
                    continue
                result.append((value, label))
            return result

        return Facets(
            parts=options("f_part"),
            rarities=[v for v, _ in options("f_rare")],
            battle_types=[v for v, _ in options("f_battle")],
        )

    @staticmethod
    def _parse_pages(soup: BeautifulSoup) -> set[int]:
        pages: set[int] = set()
        for node in soup.select("li[data-page]"):
            raw = node.get("data-page")
            try:
                pages.add(int(raw))
            except (TypeError, ValueError):
                continue
        return pages

    def _fetch_all_pages(self, payload: dict[str, str]) -> list[CollectedCard]:
        """ページャがある場合に全ページを辿る（現状1ページだが将来の弾追加に備える）。"""
        collected: list[CollectedCard] = []
        seen_keys: set[str] = set()
        page = 0
        while page < self.MAX_PAGES:
            body = dict(payload)
            if page:
                body["page"] = str(page)
            soup = self._post(body)
            for entry in self._parse_entries(soup):
                if entry.konami_image_key in seen_keys:
                    continue
                seen_keys.add(entry.konami_image_key)
                collected.append(entry)
            pages = self._parse_pages(soup)
            if not pages or max(pages) <= page:
                break
            page += 1
        return collected

    def _fetch_keys(self, payload: dict[str, str]) -> set[str]:
        try:
            return {e.konami_image_key for e in self._fetch_all_pages(payload)}
        except CrawlError as exc:
            # ファセット1本の失敗で全体を落とさない（属性が NULL になるだけ）
            logger.warning("ファセット取得に失敗しました payload=%s: %s", payload, exc)
            return set()

    # ------------------------------------------------------------------ 収集本体

    def collect(self, *, with_facets: bool = True) -> list[CollectedCard]:
        # 1) ファセットの選択肢を取得（初回は素のGET）
        base_soup = self._get()
        facets = self._parse_facets(base_soup)
        logger.info(
            "ファセット: parts=%s rarities=%s battle_types=%s",
            facets.parts,
            facets.rarities,
            facets.battle_types,
        )

        # 2) card_type × 収録弾 ごとの全カード
        #
        # part を指定しないと、公式は「いま選ばれている弾」だけを返す。
        # 2弾が出た日に既定が2弾へ変わり、1弾60枚が一度に取れなくなった
        # （そのまま掲載終了とみなして全部を無効にしてしまった）。
        # 弾は必ず指定して、1弾から順に集める。
        cards: dict[str, CollectedCard] = {}
        parts: list[tuple[str, str | None]] = (
            [(value, label) for value, label in facets.parts]
            # 弾の選択肢が読めなかったときだけ、今までどおり指定なしで取る
            or [("", None)]
        )
        for card_type in self.CARD_TYPES:
            for value, label in parts:
                payload = {"card_type": card_type}
                if value:
                    payload["part"] = value
                for entry in self._fetch_all_pages(payload):
                    cards[entry.konami_image_key] = entry
                logger.info(
                    "card_type=%s part=%s(%s) まで累計 %d 枚",
                    card_type,
                    value or "(指定なし)",
                    label or "-",
                    len(cards),
                )

        if not with_facets:
            return list(cards.values())

        # 3) レアリティを交差で決定
        for card_type in self.CARD_TYPES:
            for rarity in facets.rarities:
                keys = self._fetch_keys({"card_type": card_type, "rare": rarity})
                for key in keys:
                    if key in cards:
                        cards[key].rarity = rarity
                logger.info("rare=%s (%s): %d 枚", rarity, card_type, len(keys))

        # 4) バトルタイプ（バトルカードのみ）
        for battle_type in facets.battle_types:
            keys = self._fetch_keys({"card_type": "battle", "battle": battle_type})
            for key in keys:
                if key in cards:
                    cards[key].battle_type = battle_type
            logger.info("battle=%s: %d 枚", battle_type, len(keys))

        # 5) 収録弾
        for value, label in facets.parts:
            for card_type in self.CARD_TYPES:
                keys = self._fetch_keys({"card_type": card_type, "part": value})
                for key in keys:
                    if key in cards:
                        cards[key].series = label
                        cards[key].series_code = value
                logger.info("part=%s(%s) %s: %d 枚", value, label, card_type, len(keys))

        return list(cards.values())

    # ------------------------------------------------------------------ 画像

    def download_image(
        self,
        url: str,
        dest: Path,
        *,
        known_last_modified: dt.datetime | None = None,
    ) -> ImageDownloadResult:
        """Last-Modified が変わっていなければダウンロードしない（無駄な負荷をかけない）。

        DBに Last-Modified が無くても、ローカルにファイルがあればその更新時刻を
        If-Modified-Since に使う。DBを作り直したときに全画像を取り直さないため。
        """
        headers: dict[str, str] = {}
        reference: dt.datetime | None = known_last_modified
        if dest.exists() and dest.stat().st_size > 0:
            if reference is None:
                reference = dt.datetime.fromtimestamp(dest.stat().st_mtime, dt.timezone.utc)
            headers["If-Modified-Since"] = reference.astimezone(dt.timezone.utc).strftime(
                "%a, %d %b %Y %H:%M:%S GMT"
            )

        response = self._image_client.get(url, headers=headers)
        self.request_count += 1

        if response.status_code == 304:
            return ImageDownloadResult(
                path=str(dest), last_modified=reference, skipped=True, http_status=304
            )

        last_modified: dt.datetime | None = None
        raw_lm = response.headers.get("Last-Modified")
        if raw_lm:
            try:
                last_modified = parsedate_to_datetime(raw_lm)
            except (TypeError, ValueError):
                last_modified = None

        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(response.content)
        return ImageDownloadResult(
            path=str(dest),
            last_modified=last_modified,
            skipped=False,
            http_status=response.status_code,
        )

    # ------------------------------------------------------------------ 後始末

    def close(self) -> None:
        self._image_client.close()
        if self._owns_client:
            self._client.close()

    def __enter__(self) -> "KonamiCollector":
        return self

    def __exit__(self, *exc_info) -> None:
        self.close()
