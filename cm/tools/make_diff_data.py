"""「前回からどれだけ動いた？」動画のデータを作る（2026-11-17〜）。

    python tools/make_diff_data.py                 # 前回 = src/snapshots の一番新しいもの
    python tools/make_diff_data.py --prev 2026-11-15

公開サイトから読むだけ（GitHub Actions も DB も使わない）。
  - 今の順位・金額: /api/x-ranking.json（サイトのランキングと同じ計算。毎晩の書き出しで作る上位20件の先頭10件）
  - 値動きのグラフ: カードのページ（毎晩の組み立てで作られた作り置き）に入っている推移。
    「状態すべて」の販売中の平均で、出品が3件以上の日だけを使う（サイトの前日比・グラフと同じしきい値）
  - カードの絵: サイトが自前で配っている /img/cards/…（公式の画像サーバーには行かない）

書き出すもの:
  - src/diff.json            動画が読むデータ
  - src/snapshots/<今日>.json 今日の /api/x-ranking（次回の「前回」になる）
  - public/cards/<キー>.webp  カードの絵（.gitignore 済み。リポジトリには入れない）
"""
import argparse
import datetime as dt
import glob
import json
import os
import re
import urllib.request

SITE = "https://kadosoba.com"
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..")
SNAP = os.path.join(ROOT, "src", "snapshots")
UA = "kadosoba-video (own site)"
MIN_ASKING = 3
GRAPH_DAYS = 14


def get(path: str) -> bytes:
    req = urllib.request.Request(SITE + path, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read()


def key_of(item: dict) -> str:
    return item.get("card_id") or item["image"].split("/")[3]


def series_of(item: dict) -> dict[str, int]:
    """カードのページの推移から、状態すべて・出品3件以上の日の販売中の平均だけを取る"""
    html = get(f"/cards/{key_of(item)}").decode("utf-8").replace('\\"', '"')
    out: dict[str, int] = {}
    for m in re.finditer(r'\{"date":"(\d{4}-\d\d-\d\d)T00:00:00\.000Z"([^{}]*?)\}', html):
        body = m.group(2)
        if '"condition_grade":"all"' not in body:
            continue
        p = re.search(r'"average_asking_price":(\d+)', body)
        c = re.search(r'"asking_count":(\d+)', body)
        if p and c and int(c.group(1)) >= MIN_ASKING:
            out[m.group(1)] = int(p.group(1))
    return out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--prev", help="前回の日付（src/snapshots/<日付>.json）")
    args = ap.parse_args()

    now = json.loads(get("/api/x-ranking.json"))  # 上位20件（2026-11-23〜 静的書き出し）
    now["items"] = now["items"][:10]
    today = now["date"]
    snaps = sorted(p for p in glob.glob(os.path.join(SNAP, "*.json")) if not p.endswith(f"{today}.json"))
    prev_path = os.path.join(SNAP, f"{args.prev}.json") if args.prev else snaps[-1]
    prev = json.load(open(prev_path, encoding="utf-8"))
    prev_date = prev["date"]

    prev_rank = {key_of(it): i + 1 for i, it in enumerate(prev["items"])}
    os.makedirs(os.path.join(ROOT, "public", "cards"), exist_ok=True)

    start = (dt.date.fromisoformat(today) - dt.timedelta(days=GRAPH_DAYS)).isoformat()
    items = []
    for i, it in enumerate(now["items"]):
        k = key_of(it)
        img = it["image"].split("/")[3]
        path = os.path.join(ROOT, "public", "cards", f"{img}.webp")
        if not os.path.exists(path):
            open(path, "wb").write(get(it["image"]))
        ser = series_of(it)
        a, b = ser.get(prev_date), ser.get(today)
        items.append({
            **it,
            "key": k,
            "img": img,
            "rank": i + 1,
            "prev_rank": prev_rank.get(k),
            # 値動きは「販売中の平均」同士（両日とも出品3件以上のときだけ）。見出しの金額とは別
            "from": a,
            "to": b,
            "change": (b - a) if a and b else None,
            "change_ratio": round((b - a) / a * 100, 1) if a and b else None,
            "graph": [{"date": d, "price": p} for d, p in sorted(ser.items()) if d >= start],
        })
    # 前回はTOP10にいて、今回は外れたカード
    now_keys = {x["key"] for x in items}
    dropped = [{"name": it["name"], "key": key_of(it), "prev_rank": prev_rank[key_of(it)]}
               for it in prev["items"] if key_of(it) not in now_keys]

    json.dump({"date": today, "prev_date": prev_date, "items": items, "dropped": dropped},
              open(os.path.join(ROOT, "src", "diff.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    json.dump(now, open(os.path.join(SNAP, f"{today}.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    for x in items:
        mv = "" if x["prev_rank"] is None else f"{x['prev_rank']}→{x['rank']}"
        print(f"{x['rank']:2d} {x['name']:12s} {mv:6s} {x['from']}→{x['to']} {x['change']} {x['change_ratio']}% 点{len(x['graph'])}")
    print("外れた:", dropped)


if __name__ == "__main__":
    main()
