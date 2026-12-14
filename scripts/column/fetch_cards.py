"""コラムの記事を書くための数字を、公開サイト（kadosoba.com）から集める（2026-12-14〜、アイカツと同じ作り）。

    python scripts/column/fetch_cards.py OUT.json

GitHub Actions も Neon も使わない（公開中の作り置きのカードのページを読むだけ。動画のデータと同じ）。
対象はサイトマップに載っているカード（審査中は相場のあるカードだけ）。

1枚ごとに: key（ページのアドレス）・img（画像のキー）・番号・名前・レアリティ・パラレル・弾・種類・
price（いまの販売中の平均＝カードのページの見出しと同じ「すべて」）・asking（販売中の件数）・
series（毎日の点。状態すべて・出品3件以上の日。動画・サイトのグラフと同じしきい値）・d7・d30・peak30・low30
"""
import datetime as dt
import json
import re
import sys
import urllib.request

SITE = "https://kadosoba.com"
UA = "kadosoba-column (own site)"
MIN_ASKING = 3


def get(path: str) -> str:
    req = urllib.request.Request(SITE + path, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read().decode("utf-8")


def card(key: str) -> dict | None:
    html = get(f"/cards/{key}").replace('\\"', '"')
    m = re.search(r'"card":(\{"id":"\d+","konami_image_key":"[0-9a-f]+".*?"conditions":)', html)
    if not m:
        return None
    head = m.group(1)
    def f(name, kind="s"):
        mm = re.search(rf'"{name}":("([^"]*)"|null|true|false|-?\d+(?:\.\d+)?)', head)
        if not mm:
            return None
        v = mm.group(1)
        if v == "null":
            return None
        if v in ("true", "false"):
            return v == "true"
        if v.startswith('"'):
            return mm.group(2)
        return float(v) if "." in v else int(v)
    series: dict[str, int] = {}
    for mm in re.finditer(r'\{"date":"(\d{4}-\d\d-\d\d)T00:00:00\.000Z"([^{}]*?)\}', html):
        body = mm.group(2)
        if '"condition_grade":"all"' not in body:
            continue
        p = re.search(r'"average_asking_price":(\d+)', body)
        c = re.search(r'"asking_count":(\d+)', body)
        if p and c and int(c.group(1)) >= MIN_ASKING:
            series[mm.group(1)] = int(p.group(1))
    return {
        "key": key,
        "img": f("konami_image_key"),
        "no": f("card_id"),
        "name": f("name"),
        "rarity": f("rarity"),
        "parallel": bool(f("is_parallel")),
        "type": f("card_type"),
        "set": f("series"),
        "price": f("display_price"),
        "asking": f("asking_count") or 0,
        "series": [{"date": d, "price": v} for d, v in sorted(series.items())],
    }


def at(series: list[dict], day: str):
    ps = [p for p in series if p["date"] <= day]
    return ps[-1]["price"] if ps else None


def main() -> None:
    out = sys.argv[1]
    xml = get("/sitemap.xml")
    keys = sorted(set(re.findall(r"/cards/([A-Za-z0-9-]+)<", xml)))
    cards = [c for c in (card(k) for k in keys) if c]
    last = max((p["date"] for c in cards for p in c["series"]), default=None)
    for c in cards:
        if not last:
            break
        d = dt.date.fromisoformat(last)
        c["d7"] = at(c["series"], (d - dt.timedelta(days=7)).isoformat())
        c["d30"] = at(c["series"], (d - dt.timedelta(days=30)).isoformat())
        win = [p["price"] for p in c["series"] if p["date"] >= (d - dt.timedelta(days=30)).isoformat()]
        c["peak30"] = max(win) if win else None
        c["low30"] = min(win) if win else None
    json.dump({"asOf": last, "fetched": dt.datetime.now().isoformat(timespec="minutes"), "cards": cards},
              open(out, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(json.dumps({"asOf": last, "cards": len(cards), "priced": sum(1 for c in cards if c["price"])}))


if __name__ == "__main__":
    main()
