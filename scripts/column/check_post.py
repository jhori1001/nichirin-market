"""コラム記事（frontend/content/column/*.json）の確認（2026-12-14〜、アイカツと同じ。カドソバはカードを key・img で指す）。

    python scripts/column/check_post.py frontend/content/column/<slug>.json [DATA.json]

見るもの: 形（必須の項目・ブロックの種類）・slug と日付・ほかの記事と題名がかぶっていないか・
本文の長さ（薄い記事を出さない）・リンクがサイトの中だけか・表のカードの金額が DATA（fetch_cards.py の出力）と合うか。
"""
import datetime as dt
import glob
import json
import os
import re
import sys

KINDS = {"h2", "h3", "p", "ul", "ol", "cards", "table", "point", "chart"}
CATS = {"ranking", "news", "character", "beginner"}
MIN_CHARS = 1500
# 1日に出す記事の数（2026-12-15、ユーザー指示「1日2記事投稿するようにして、特に最新弾出た時は3記事」）。
# 新しい弾の発売日から NEW_SET_DAYS 日のあいだは3本まで。新しい弾が出たら NEW_SETS に足す（バトスラの3弾は 2026-12-03。4弾が決まったら足す）
PER_DAY = 2
PER_DAY_NEW_SET = 3
NEW_SET_DAYS = 7
NEW_SETS = {"3弾": "2026-12-03"}


def text_of(b: dict) -> str:
    if b["type"] in ("ul", "ol"):
        return "".join(b["items"])
    if b["type"] == "table":
        return "".join("".join(r) for r in b["rows"])
    if b["type"] == "cards":
        return ""
    return b.get("text", "") + b.get("title", "")


def main() -> None:
    path = sys.argv[1]
    data = json.load(open(sys.argv[2], encoding="utf-8")) if len(sys.argv) > 2 else None
    p = json.load(open(path, encoding="utf-8"))
    errs: list[str] = []
    for k in ("slug", "date", "asOf", "category", "icon", "title", "description", "lead", "blocks"):
        if not p.get(k):
            errs.append(f"{k} がない")
    if os.path.basename(path) != f"{p.get('slug')}.json":
        errs.append("ファイル名と slug が違う")
    if not re.fullmatch(r"\d{4}-\d\d-\d\d-[a-z0-9-]+", p.get("slug", "")):
        errs.append("slug は 日付-英小文字 の形にする")
    if not p.get("slug", "").startswith(p.get("date", "x")):
        errs.append("slug の頭と date が違う")
    if p.get("category") not in CATS:
        errs.append("category が違う")
    if not 20 <= len(p.get("title", "")) <= 60:
        errs.append(f"題名の長さ {len(p.get('title', ''))}（20〜60）")
    if not 60 <= len(p.get("description", "")) <= 160:
        errs.append(f"説明の長さ {len(p.get('description', ''))}（60〜160）")
    for b in p.get("blocks", []):
        if b.get("type") not in KINDS:
            errs.append(f"知らないブロック {b.get('type')}")
    body = p.get("lead", "") + "".join(text_of(b) for b in p.get("blocks", []))
    plain = re.sub(r"\[([^\]]+)\]\([^)]+\)|\*\*", lambda m: m.group(1) or "", body)
    if len(plain) < MIN_CHARS:
        errs.append(f"本文が短い {len(plain)}字（{MIN_CHARS}字以上）")
    # 太字の中にリンクを入れると、リンクにならず文字のまま出る（2026-12-14 に見つけた）
    for bold in re.findall(r"\*\*(.+?)\*\*", body):
        if "](" in bold:
            errs.append(f"太字の中にリンクがある: **{bold[:30]}…**（太字とリンクを分ける）")
    for url in re.findall(r"\]\(([^)]+)\)", body):
        if not url.startswith("/"):
            errs.append(f"外へのリンク {url}（サイトの中だけにする）")
    # アイキャッチ（2026-12-12〜 必ず。ユーザー指示「アイキャッチ画像は今後絶対入れたい」）
    eye = p.get("eye") or []
    if not 1 <= len(eye) <= 3:
        errs.append("eye（アイキャッチのカード）を1〜3枚入れる")
    if data:
        known = {c["key"]: c for c in data["cards"]}
        for e in eye:
            k = known.get(e.get("code"))
            if not k:
                errs.append(f"eye のカード {e.get('code')} がデータに無い")
            elif e.get("img") != k["img"]:
                errs.append(f"eye の {e['code']} の img がデータと違う")
    if not any(b["type"] == "chart" for b in p.get("blocks", [])):
        errs.append("グラフ（chart）が1つも無い")
    if sum(1 for b in p.get("blocks", []) if b["type"] == "h2") < 3:
        errs.append("見出し（h2）が3つ未満")
    others = [json.load(open(f, encoding="utf-8")) for f in glob.glob(os.path.join(os.path.dirname(path), "*.json")) if os.path.abspath(f) != os.path.abspath(path)]
    for o in others:
        if o["title"] == p.get("title"):
            errs.append(f"題名が {o['slug']} と同じ")
    same_day = [o["slug"] for o in others if o["date"] == p.get("date")]
    try:
        day = dt.date.fromisoformat(p.get("date", ""))
        fresh = any(0 <= (day - dt.date.fromisoformat(d)).days < NEW_SET_DAYS for d in NEW_SETS.values())
    except ValueError:
        fresh = False
    limit = PER_DAY_NEW_SET if fresh else PER_DAY
    if len(same_day) + 1 > limit:
        errs.append(f"同じ日の記事が多い（{len(same_day) + 1}本・上限{limit}本）: {', '.join(same_day)}")
    if data:
        cards = {c["key"]: c for c in data["cards"]}
        for b in p.get("blocks", []):
            for r in b.get("rows", []) if b["type"] == "cards" else []:
                c = cards.get(r["code"])
                if not c:
                    errs.append(f"知らないカード {r['code']}")
                    continue
                if r.get("img") != c["img"]:
                    errs.append(f"{r['code']} の img がデータと違う")
                if r.get("price") and r["price"] != c["price"]:
                    errs.append(f"{r['code']} の金額 {r['price']} がデータ {c['price']} と違う")
    print(json.dumps({"ok": not errs, "chars": len(plain), "errors": errs}, ensure_ascii=False, indent=1))
    sys.exit(1 if errs else 0)


if __name__ == "__main__":
    main()
