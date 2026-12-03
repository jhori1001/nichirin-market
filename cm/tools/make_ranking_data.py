"""「高額カード TOP10」動画のデータを、公開サイトから作る（2026-12-01〜）。

    python tools/make_ranking_data.py                  # 全体の TOP10
    python tools/make_ranking_data.py --series 3弾      # 3弾だけの TOP10（「3弾 高額カード TOP10（速報）」）
    python tools/make_ranking_data.py --series 3弾 --min 5   # 5枚に満たなければ作らない（終了コード 3）

読むのは公開サイトの作り置きだけ（GitHub Actions も DB も使わない）。
  - 順位・金額: /api/x-ranking.json（サイトのランキングと同じ計算。毎晩の書き出しで作る）
      items     … 全体の上位20件
      by_series … 弾ごとの上位10件
  - カードの絵: サイトが自前で配っている /img/cards/…（公式の画像サーバーには行かない）

書き出すもの:
  - src/data.json           動画（RankingTop10）が読むデータ。弾を指定したときは label に弾の名前
  - public/cards/<キー>.webp カードの絵（.gitignore 済み。リポジトリには入れない）
"""
import argparse
import json
import os
import re
import sys
import urllib.request

SITE = "https://kadosoba.com"
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..")
UA = "kadosoba-video (own site)"


def get(path: str) -> bytes:
    req = urllib.request.Request(SITE + path, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read()


def series_items(series: str) -> list[dict]:
    """カード一覧の作り置き（/cards）に入っているカードのデータから、その弾の速報ランキングを作る"""
    html = get("/cards").decode("utf-8").replace('\\\\"', '"').replace('\\"', '"')
    starts = [m.start() for m in re.finditer(r'\{"id":"\d+","konami_image_key":"[0-9a-f]{32}"', html)]
    out = []
    for i, st in enumerate(starts):
        chunk = html[st : starts[i + 1] if i + 1 < len(starts) else st + 6000]

        def field(name: str):
            m = re.search(r'"' + name + r'":(null|true|false|"[^"]*"|-?[0-9.]+)', chunk)
            if not m or m.group(1) == "null":
                return None
            v = m.group(1)
            return v.strip('"') if v.startswith('"') else (v == "true" if v in ("true", "false") else float(v))

        if field("series") != series or not field("image_front_url"):
            continue
        n = int(field("asking_count") or 0)
        ask = field("average_asking_price")
        shop = re.search(r'"shop_price":\{"price":(\d+)', chunk)
        if n >= 1 and ask:
            price, source = int(ask), "flea"
        elif shop:
            price, source = int(shop.group(1)), "shop"
        else:
            continue
        out.append({
            "name": field("name") or "",
            "card_id": field("card_id"),
            "price": price,
            "price_source": source,
            "asking_count": n,
            "rarity": field("rarity"),
            "is_parallel": bool(field("is_parallel")),
            "card_type": field("card_type"),
            "series": series,
            "image": field("image_front_url"),
        })
    # 同じカードが作り置きに2回出てくることがあるので、番号でまとめる
    seen, uniq = set(), []
    for it in sorted(out, key=lambda x: -x["price"]):
        k = it["card_id"] or it["image"]
        if k in seen:
            continue
        seen.add(k)
        uniq.append(it)
    return uniq


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--series", help="弾（例 3弾）。省略で全体")
    ap.add_argument("--n", type=int, default=10, help="何位まで（最大10）")
    ap.add_argument("--min", type=int, default=3, help="この枚数に満たなければ作らない")
    args = ap.parse_args()

    ranking = json.loads(get("/api/x-ranking.json"))
    if args.series:
        # 新しい弾の速報（2026-12-03〜）。発売直後は出品が少なく、サイトの見出しの相場（出品3件以上）が
        # ほとんど出ないので、カード一覧の作り置きから自分で並べる:
        #   フリマの出品が1件以上 → 販売中の平均（画面に「出品N件」と出す）
        #   0件 → 店の参考価格（あれば）
        items = series_items(args.series)[: args.n]
    else:
        items = ranking["items"][: args.n]
    items = [it for it in items if it.get("image") and it.get("price")]
    print(f"{ranking['date']} {args.series or '全体'}: {len(items)}枚")
    for i, it in enumerate(items, 1):
        src = "店" if it.get("price_source") == "shop" else f"フリマ{it.get('asking_count', '')}件"
        print(f"  {i:2d}. {it.get('card_id') or '-':8s} {it['name']} {it['rarity']}{' パラレル' if it['is_parallel'] else ''} {it['price']:,}円（{src}）")
    if len(items) < args.min:
        print(f"{args.min}枚に満たないので作りません（相場の付いたカードがまだ少ない）")
        sys.exit(3)

    os.makedirs(os.path.join(ROOT, "public", "cards"), exist_ok=True)
    for it in items:
        key = it["image"].split("/")[3]
        path = os.path.join(ROOT, "public", "cards", f"{key}.webp")
        if not os.path.exists(path):
            open(path, "wb").write(get(it["image"]))

    data = {"date": ranking["date"], "items": items}
    if args.series:
        data["label"] = args.series
    json.dump(data, open(os.path.join(ROOT, "src", "data.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
