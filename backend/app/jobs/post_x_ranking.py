"""総合カードランキング上位5件を、Xに毎日投稿する。

数字の計算はサイト側（getCards/effectivePrice）に任せ、ここでは
`{SITE_URL}/api/x-ranking` のJSONをそのまま文章にするだけにする。
価格や前日比の基準をここで作り直すと、サイトの表示と静かにズレて
気づけなくなる（このリポジトリで何度も起きたやつ）。

    python -m app.jobs.post_x_ranking           # 投稿文を確認するだけ
    python -m app.jobs.post_x_ranking --apply    # 実際に投稿する

X Developer Portal で作ったアプリの OAuth 1.0a キー（Read and Write 権限）を
.env か環境変数（X_API_KEY / X_API_SECRET / X_ACCESS_TOKEN /
X_ACCESS_TOKEN_SECRET）に入れておくこと。空のままだと --apply を付けても
投稿せず止まる。
"""

from __future__ import annotations

import argparse
import logging

import requests
from requests_oauthlib import OAuth1

from app.config import settings

logger = logging.getLogger(__name__)

X_POST_URL = "https://api.x.com/2/tweets"
# X（旧Twitter）の文字数カウントは twitter-text 準拠で厳密には複雑だが、
# ここでは「全角(CJKなど)は2、半角は1」という単純な近似で見積もる。
# 実際の上限(280)より手前の MAX_WEIGHT で止め、安全側に余裕を持たせる
MAX_WEIGHT = 260


def weighted_len(text: str) -> int:
    total = 0
    for ch in text:
        total += 1 if ch.isascii() else 2
    return total


def fetch_ranking() -> dict:
    url = f"{settings.site_url}/api/x-ranking"
    resp = requests.get(url, timeout=20)
    resp.raise_for_status()
    return resp.json()


def format_line(rank: int, item: dict) -> str:
    name = item["name"] or "（名称未入力）"
    price = f"{item['price']:,}円"
    amount = item.get("diff_amount")
    if amount is None:
        diff = "ー"
    else:
        sign = "+" if amount >= 0 else ""
        diff = f"{sign}{amount:,}"
    return f"{rank} {name} {price}({diff})"


def build_tweet(data: dict) -> str:
    date = data.get("date", "")
    lines = [f"バトスラ 相場ランキング {date}", ""]
    for i, item in enumerate(data.get("items", []), start=1):
        lines.append(format_line(i, item))
    lines += ["", f"{settings.site_url}/ranking", "#鬼滅の刃 #バトスラ"]
    text = "\n".join(lines)

    w = weighted_len(text)
    if w > MAX_WEIGHT:
        logger.warning("投稿文が長すぎる（見積り%d）。ハッシュタグを削って詰める", w)
        lines = lines[:-1]  # ハッシュタグを落とす
        text = "\n".join(lines)
    return text


def post_tweet(text: str) -> None:
    missing = [
        name
        for name, value in [
            ("X_API_KEY", settings.x_api_key),
            ("X_API_SECRET", settings.x_api_secret),
            ("X_ACCESS_TOKEN", settings.x_access_token),
            ("X_ACCESS_TOKEN_SECRET", settings.x_access_token_secret),
        ]
        if not value
    ]
    if missing:
        raise SystemExit(f"Xの投稿キーが未設定です: {', '.join(missing)}")

    auth = OAuth1(
        settings.x_api_key,
        settings.x_api_secret,
        settings.x_access_token,
        settings.x_access_token_secret,
    )
    resp = requests.post(X_POST_URL, auth=auth, json={"text": text}, timeout=20)
    if resp.status_code >= 300:
        raise SystemExit(f"投稿に失敗しました: {resp.status_code} {resp.text}")
    logger.info("投稿しました: %s", resp.json())


def main() -> None:
    parser = argparse.ArgumentParser(description="総合ランキング上位5件をXに投稿する")
    parser.add_argument("--apply", action="store_true", help="実際に投稿する")
    args = parser.parse_args()

    logging.basicConfig(
        level=settings.log_level, format="%(asctime)s %(levelname)-5s [%(name)s] %(message)s"
    )

    data = fetch_ranking()
    if not data.get("items"):
        logger.warning("ランキングが空です。投稿を見送ります")
        return

    text = build_tweet(data)
    logger.info("投稿文（見積り文字重み %d）:\n%s", weighted_len(text), text)

    if args.apply:
        post_tweet(text)
    else:
        logger.info("（確認だけ。--apply を付けると実際に投稿する）")


if __name__ == "__main__":
    main()
