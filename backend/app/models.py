"""全テーブル定義。

Phase 1 の時点で Phase 2〜6 で使うテーブルまで作ってしまう。
理由: 後からのマイグレーション追加より、最初に一括で作った方が
      日次バッチのトランザクション境界を設計しやすいため。
会員機能まわり (users / favorites / user_cards / alert_rules) だけは
Phase 7 で追加する（cards.id を参照するだけなので既存テーブルの変更は発生しない）。
"""

from __future__ import annotations

import datetime as dt
import uuid
from typing import Any

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    LargeBinary,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base

# ---------------------------------------------------------------- 定数


class CardType:
    BATTLE = "battle"
    SUPPORT = "support"


class SaleSource:
    MANUAL = "manual"
    YAHOO_FLEA = "yahoo_flea"
    YAHOO_AUCTION = "yahoo_auction"


class ListingStatus:
    """出品の状態。

    Yahoo!フリマは robots.txt で「売却済みだけの検索」を禁止しているため、
    販売中(open)を毎日記録し、消えたものを個別ページで確認して
    sold / withdrawn に確定させる（listing_tracker.py）。
    相場計算に使うのは sold のみ。
    """

    OPEN = "open"          # 販売中
    SOLD = "sold"          # 売却済み（相場計算の対象）
    WITHDRAWN = "withdrawn"  # 取り消し・削除
    UNKNOWN = "unknown"


class BuybackStatus:
    PUBLISHED = "published"          # 価格公開
    QUOTE_REQUIRED = "quote_required"  # 要見積
    SUSPENDED = "suspended"          # 買取停止
    NOT_LISTED = "not_listed"        # 対象なし


class BatchStatus:
    RUNNING = "running"
    SUCCESS = "success"
    PARTIAL = "partial"
    FAILED = "failed"


class LogStatus:
    SUCCESS = "success"
    SKIPPED = "skipped"
    FAILED = "failed"


# ---------------------------------------------------------------- cards


class Card(Base):
    """カードマスタ。

    konami_image_key（公式画像URLの c= 値）が公式との突合に使う自然キー。
    card_id（A01-001）は公式HTMLに存在しないため NULL 許容とし、
    CSV 取り込みまたは将来の OCR で後から埋める。
    """

    __tablename__ = "cards"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)

    # 公式由来（自動取得できる）
    konami_image_key: Mapped[str] = mapped_column(String(32), nullable=False, unique=True)
    konami_element_id: Mapped[str | None] = mapped_column(String(32))
    card_type: Mapped[str] = mapped_column(String(16), nullable=False)
    battle_type: Mapped[str | None] = mapped_column(String(8))
    rarity: Mapped[str | None] = mapped_column(String(16))
    series: Mapped[str | None] = mapped_column(String(32))
    series_code: Mapped[str | None] = mapped_column(String(16))
    image_front_url: Mapped[str | None] = mapped_column(Text)
    image_back_url: Mapped[str | None] = mapped_column(Text)
    official_url: Mapped[str | None] = mapped_column(Text)

    # ローカル保存した画像
    image_front_path: Mapped[str | None] = mapped_column(Text)
    image_back_path: Mapped[str | None] = mapped_column(Text)
    image_front_last_modified: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))
    image_back_last_modified: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))
    image_phash: Mapped[int | None] = mapped_column(BigInteger)

    # 手入力 / OCR で埋める
    card_id: Mapped[str | None] = mapped_column(String(32), unique=True)
    name: Mapped[str | None] = mapped_column(String(128))
    is_parallel: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    search_keywords: Mapped[str | None] = mapped_column(Text)

    # 外部サイト
    surugaya_url: Mapped[str | None] = mapped_column(Text)

    # 状態
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    first_seen_at: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    last_seen_at: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    created_at: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )

    daily_prices: Mapped[list["DailyPrice"]] = relationship(back_populates="card")

    __table_args__ = (
        CheckConstraint("card_type IN ('battle','support')", name="ck_cards_card_type"),
        Index("ix_cards_card_id", "card_id"),
        Index("ix_cards_rarity", "rarity"),
        Index("ix_cards_series", "series"),
        Index("ix_cards_card_type", "card_type"),
        Index("ix_cards_is_active", "is_active"),
    )

    @property
    def is_master_complete(self) -> bool:
        return bool(self.card_id and self.name)

    def __repr__(self) -> str:  # pragma: no cover
        return f"<Card {self.card_id or self.konami_image_key[:8]} {self.name or '(未設定)'}>"


# ---------------------------------------------------------------- sale_listings


class SaleListing(Base):
    """成約（売却済み）商品。

    要件20の mercari_sales を source 列付きに一般化したもの。
    source='mercari' で絞れば元の要件と等価。
    判定で落とした商品も証跡として残す（card_pk が NULL のこともある）。
    """

    __tablename__ = "sale_listings"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    source: Mapped[str] = mapped_column(String(16), nullable=False)
    external_id: Mapped[str] = mapped_column(String(64), nullable=False)
    card_pk: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("cards.id", ondelete="SET NULL")
    )

    url: Mapped[str | None] = mapped_column(Text)
    title: Mapped[str | None] = mapped_column(Text)
    description_excerpt: Mapped[str | None] = mapped_column(Text)
    price: Mapped[int] = mapped_column(Integer, nullable=False)
    currency: Mapped[str] = mapped_column(String(8), nullable=False, default="JPY")
    sold_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))
    # sold_at が本物か（商品ページの更新日、または「販売中→売却」を観測できたもの）。
    # 検索結果でいきなり売却済みとして見つけた出品は、実際に売れた日が分からないため
    # 発見日時が入っている。それを相場の期間集計に混ぜないよう False で区別する。
    sold_at_confirmed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    image_url: Mapped[str | None] = mapped_column(Text)
    image_phash: Mapped[int | None] = mapped_column(BigInteger)
    item_condition: Mapped[str | None] = mapped_column(String(32))

    match_score: Mapped[int | None] = mapped_column(Integer)
    is_adopted: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    exclusion_reason: Mapped[str | None] = mapped_column(String(64))

    # 状態（美品 / 傷あり）。item_condition から conditions.classify で決める
    condition_grade: Mapped[str] = mapped_column(String(16), nullable=False, default="unknown")

    # 出品の追跡（Yahoo!フリマ方式）
    listing_status: Mapped[str] = mapped_column(
        String(16), nullable=False, default=ListingStatus.UNKNOWN
    )
    raw_status: Mapped[str | None] = mapped_column(String(32))
    # 出品日時（検索結果の openTime）。販売中の平均から、売れ残りの古い出品を外すのに使う。
    # 0019 より前に見つけた出品は、次の走査で入る（backfill_listed_at で埋めてもよい）
    listed_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))
    first_seen_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))
    last_seen_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))
    resolved_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))

    collected_at: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    raw: Mapped[dict | None] = mapped_column(JSONB)

    __table_args__ = (
        UniqueConstraint("source", "external_id", name="uq_sale_listings_source_external"),
        Index("ix_sale_listings_card_adopted", "card_pk", "is_adopted", "sold_at"),
        Index("ix_sale_listings_source", "source"),
        Index("ix_sale_listings_tracking", "source", "listing_status", "last_seen_at"),
        Index(
            "ix_sale_listings_condition",
            "card_pk",
            "source",
            "listing_status",
            "condition_grade",
        ),
    )


# ---------------------------------------------------------------- daily_prices


class DailyPrice(Base):
    """カードごとの日次相場（要件13）。グラフはこのテーブルだけを読む。"""

    __tablename__ = "daily_prices"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    card_pk: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("cards.id", ondelete="CASCADE"), nullable=False
    )
    date: Mapped[dt.date] = mapped_column(Date, nullable=False)
    source: Mapped[str] = mapped_column(String(16), nullable=False, default=SaleSource.YAHOO_FLEA)
    # all（すべて） / mint（美品） / damaged（傷あり）
    condition_grade: Mapped[str] = mapped_column(String(16), nullable=False, default="all")

    average_price: Mapped[int | None] = mapped_column(Integer)
    median_price: Mapped[int | None] = mapped_column(Integer)
    min_price: Mapped[int | None] = mapped_column(Integer)
    max_price: Mapped[int | None] = mapped_column(Integer)
    sample_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    excluded_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    # 何日ぶんの成約から出した相場か（30 / 90 など）。画面に「過去30日」と出すのに使う
    window_days: Mapped[int | None] = mapped_column(Integer)
    confidence: Mapped[str | None] = mapped_column(String(16))

    # 成約データが溜まるまでの間の目安として、販売中の最安値も持っておく
    lowest_asking_price: Mapped[int | None] = mapped_column(Integer)
    asking_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    # 販売中の出品の平均（外れ値を除いたもの）。グラフの主役はこれ（0015）
    average_asking_price: Mapped[int | None] = mapped_column(Integer)

    # 非正規化（グラフ描画高速化のため。正は buyback_prices）
    surugaya_buy_price: Mapped[int | None] = mapped_column(Integer)

    updated_at: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )

    card: Mapped["Card"] = relationship(back_populates="daily_prices")

    __table_args__ = (
        UniqueConstraint(
            "card_pk",
            "date",
            "source",
            "condition_grade",
            name="uq_daily_prices_card_date_source_cond",
        ),
        Index("ix_daily_prices_date", "date"),
    )


# ---------------------------------------------------------------- buyback_prices


class BuybackPrice(Base):
    """買取価格履歴（要件11）。初期版は shop='surugaya' のみ。"""

    __tablename__ = "buyback_prices"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    card_pk: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("cards.id", ondelete="CASCADE"), nullable=False
    )
    shop: Mapped[str] = mapped_column(String(32), nullable=False, default="surugaya")
    date: Mapped[dt.date] = mapped_column(Date, nullable=False)
    price: Mapped[int | None] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(24), nullable=False)
    url: Mapped[str | None] = mapped_column(Text)
    product_code: Mapped[str | None] = mapped_column(String(64))
    fetched_at: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    __table_args__ = (
        UniqueConstraint("card_pk", "shop", "date", name="uq_buyback_card_shop_date"),
        Index("ix_buyback_prices_date", "date"),
    )


# ---------------------------------------------------------------- batches / crawl_logs


class Batch(Base):
    """バッチ実行単位（要件19）。"""

    __tablename__ = "batches"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(String(64), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default=BatchStatus.RUNNING)
    started_at: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    finished_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))
    stats: Mapped[dict | None] = mapped_column(JSONB)
    error: Mapped[str | None] = mapped_column(Text)

    logs: Mapped[list["CrawlLog"]] = relationship(back_populates="batch")

    __table_args__ = (Index("ix_batches_started_at", "started_at"),)


class CrawlLog(Base):
    """個別処理ログ。カード1枚・URL1本ごとに1行（要件19）。"""

    __tablename__ = "crawl_logs"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    batch_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("batches.id", ondelete="CASCADE")
    )
    job_name: Mapped[str] = mapped_column(String(64), nullable=False)
    card_pk: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("cards.id", ondelete="SET NULL")
    )
    target_url: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    http_status: Mapped[int | None] = mapped_column(Integer)
    message: Mapped[str | None] = mapped_column(Text)
    fetched_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    adopted_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    excluded_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    started_at: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    finished_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))
    duration_ms: Mapped[int | None] = mapped_column(Integer)

    batch: Mapped["Batch | None"] = relationship(back_populates="logs")

    __table_args__ = (
        Index("ix_crawl_logs_batch", "batch_id"),
        Index("ix_crawl_logs_status", "status"),
        Index("ix_crawl_logs_started_at", "started_at"),
    )


# ---------------------------------------------------------------- app_settings


class AppSetting(Base):
    """閾値などの設定値（要件9・10）。ハードコードしないための受け皿。"""

    __tablename__ = "app_settings"

    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    value: Mapped[Any] = mapped_column(JSONB, nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    updated_at: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )


# ---------------------------------------------------------------- card_images


class CardImage(Base):
    """カード画像を自前で持つためのテーブル（0016）。

    以前は KONAMI 公式の画像URLを画面から直接参照していた。見に来た人の
    ブラウザが毎回公式のサーバーから元画像（1枚300〜450KB）を取るので、
    アクセスが増えるほど公式の通信量を使ってしまう。
    毎日の処理で1回だけ取りに行き、縮小してここに置き、サイトから配る。

    variant は用途ごとの大きさ。
      thumb: 一覧やタイル用。長い辺 440px
      large: カード詳細と拡大表示用。元の大きさのまま WebP に詰め直す
    """

    __tablename__ = "card_images"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    card_pk: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("cards.id", ondelete="CASCADE"), nullable=False
    )
    side: Mapped[str] = mapped_column(String(8), nullable=False)  # front / back
    variant: Mapped[str] = mapped_column(String(8), nullable=False)  # thumb / large
    content_type: Mapped[str] = mapped_column(String(32), nullable=False, default="image/webp")
    data: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    width: Mapped[int] = mapped_column(Integer, nullable=False)
    height: Mapped[int] = mapped_column(Integer, nullable=False)
    byte_size: Mapped[int] = mapped_column(Integer, nullable=False)
    # 中身が変わったかを画面側で見分ける目印（配信時の ETag にも使う）
    sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    # 取りに行ったときの公式の Last-Modified。次回は変わっていなければ取り直さない
    source_url: Mapped[str | None] = mapped_column(Text)
    source_last_modified: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )

    __table_args__ = (
        UniqueConstraint("card_pk", "side", "variant", name="uq_card_images_card_side_variant"),
        CheckConstraint("side in ('front', 'back')", name="ck_card_images_side"),
        CheckConstraint("variant in ('thumb', 'large')", name="ck_card_images_variant"),
    )


class ShopPrice(Base):
    """カードショップの販売価格（0017）。

    フリマの相場が出せないカードに「ショップ参考価格」として出す。
    フリマ相場とは別の物差し（店の定価）なので、daily_prices には混ぜない。
    店の一覧に無いカードは行を作らない。在庫0は stock=0 で行を作り、
    画面に「在庫なし」を出す（2026-10-02）。画面は最新の日付の行だけを見る。
    """

    __tablename__ = "shop_prices"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    card_pk: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("cards.id", ondelete="CASCADE"), nullable=False
    )
    shop: Mapped[str] = mapped_column(String(32), nullable=False)
    date: Mapped[dt.date] = mapped_column(Date, nullable=False)
    price: Mapped[int] = mapped_column(Integer, nullable=False)
    stock: Mapped[int | None] = mapped_column(Integer)
    url: Mapped[str | None] = mapped_column(Text)
    fetched_at: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    __table_args__ = (
        UniqueConstraint("card_pk", "shop", "date", name="uq_shop_prices_card_shop_date"),
        Index("ix_shop_prices_date", "date"),
    )


class ShopFetchLog(Base):
    """ショップの価格を取った日ごとの記録（0018）。

    shop_prices は在庫のあるカードの行だけなので、行が無い日が
    「在庫が無かった」のか「取得に失敗した」のかを、これで区別する。
    complete が true の日に行が無ければ、その日は在庫が無かった。
    将来ショップ価格をグラフにするとき、線を途切れさせる理由を決めるために使う。
    """

    __tablename__ = "shop_fetch_logs"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    shop: Mapped[str] = mapped_column(String(32), nullable=False)
    date: Mapped[dt.date] = mapped_column(Date, nullable=False)
    complete: Mapped[bool] = mapped_column(Boolean, nullable=False)
    items: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    in_stock: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    fetched_at: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    __table_args__ = (
        UniqueConstraint("shop", "date", name="uq_shop_fetch_logs_shop_date"),
    )


class AikatsuCard(Base):
    """アイカツ！アンコールのカード図鑑（0020）。

    鬼滅（Card）とは別ゲームなので別テーブルにする。公式サイト
    (dcd.aikatsu.com) のHTMLにはカード名・アイドル名が文字として存在せず、
    画像ファイル名（例: "E1-01_PR"）しか自動取得できない。カード名などは
    鬼滅の card_id / name と同じく、取り込み後に手入力で埋める想定。

    いまのところ価格追跡（Yahoo!フリマ巡回・判定）はせず、図鑑（一覧・画像）
    のみ。
    """

    __tablename__ = "aikatsu_cards"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)

    # 公式由来（自動取得できる）。画像ファイル名そのもの（例: "E1-01_PR"）
    official_code: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    series_code: Mapped[str | None] = mapped_column(String(16))
    card_number: Mapped[str | None] = mapped_column(String(16))
    code_suffix: Mapped[str | None] = mapped_column(String(16))
    image_front_url: Mapped[str | None] = mapped_column(Text)
    image_back_url: Mapped[str | None] = mapped_column(Text)
    official_url: Mapped[str | None] = mapped_column(Text)

    # 手入力で埋める
    name: Mapped[str | None] = mapped_column(String(128))
    idol_name: Mapped[str | None] = mapped_column(String(64))
    rarity: Mapped[str | None] = mapped_column(String(16))
    is_parallel: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)

    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    first_seen_at: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    last_seen_at: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    created_at: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )

    __table_args__ = (Index("ix_aikatsu_cards_series_code", "series_code"),)


class AikatsuCardImage(Base):
    """アイカツカードの画像本体（card_images と同じ考え方。0020）。

    自前のDBに置き、見に来た人のブラウザには公式サーバーを叩かせない。
    """

    __tablename__ = "aikatsu_card_images"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    card_pk: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("aikatsu_cards.id", ondelete="CASCADE"), nullable=False
    )
    side: Mapped[str] = mapped_column(String(8), nullable=False)  # front / back
    variant: Mapped[str] = mapped_column(String(8), nullable=False)  # thumb / large
    content_type: Mapped[str] = mapped_column(String(32), nullable=False, default="image/webp")
    data: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    width: Mapped[int] = mapped_column(Integer, nullable=False)
    height: Mapped[int] = mapped_column(Integer, nullable=False)
    byte_size: Mapped[int] = mapped_column(Integer, nullable=False)
    sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    source_url: Mapped[str | None] = mapped_column(Text)
    source_last_modified: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )

    __table_args__ = (
        UniqueConstraint(
            "card_pk", "side", "variant", name="uq_aikatsu_card_images_card_side_variant"
        ),
        CheckConstraint("side in ('front', 'back')", name="ck_aikatsu_card_images_side"),
        CheckConstraint("variant in ('thumb', 'large')", name="ck_aikatsu_card_images_variant"),
    )
