"""環境変数の集約。値はすべて .env から差し替え可能にする（ハードコード禁止）。"""

from __future__ import annotations

from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    # --- DB ---
    # 実際の接続先は .env か環境変数 DATABASE_URL で指定する（既定値は動かないダミー）
    database_url: str = "postgresql+psycopg://nichirin:CHANGE_ME@localhost:5432/nichirin"

    # --- ストレージ ---
    storage_dir: str = "./storage"

    # --- クローラの名乗り ---
    crawler_contact: str = "your-mail@example.com"
    crawler_user_agent: str = (
        "NichirinMarketBot/0.1 (personal card price tracker; contact: your-mail@example.com)"
    )

    # --- クロール挙動 ---
    konami_interval_sec: float = 3.0
    yahoo_flea_interval_sec: float = 3.0
    # 画像は別ホスト(CDN)なので一覧ページより短い間隔でよい
    konami_image_interval_sec: float = 1.0
    surugaya_interval_sec: float = 30.0
    crawl_max_retries: int = 3
    crawl_timeout_sec: int = 20
    crawl_connect_timeout_sec: int = 5

    # --- 収集対象URL ---
    konami_base_url: str = "https://p.eagate.573.jp/game/kimetsu/bslash/"
    konami_card_list_path: str = "card/index.html"

    # --- その他 ---
    tz: str = "Asia/Tokyo"
    log_level: str = "INFO"

    # --- サイト ---
    site_url: str = "https://kadosoba.com"

    # --- X（旧Twitter）投稿 ---
    # X Developer Portal で作ったアプリの OAuth 1.0a 用キー（Read and Write 権限必須）。
    # .env か GitHub Secrets から渡す。空のままだと post_x_ranking.py は投稿せず止まる
    x_api_key: str = ""
    x_api_secret: str = ""
    x_access_token: str = ""
    x_access_token_secret: str = ""

    @property
    def konami_card_list_url(self) -> str:
        return self.konami_base_url + self.konami_card_list_path


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
