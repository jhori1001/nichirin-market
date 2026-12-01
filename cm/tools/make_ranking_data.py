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


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--series", help="弾（例 3弾）。省略で全体")
    ap.add_argument("--n", type=int, default=10, help="何位まで（最大10）")
    ap.add_argument("--min", type=int, default=3, help="この枚数に満たなければ作らない")
    args = ap.parse_args()

    ranking = json.loads(get("/api/x-ranking.json"))
    if args.series:
        items = (ranking.get("by_series") or {}).get(args.series, [])[: args.n]
    else:
        items = ranking["items"][: args.n]
    items = [it for it in items if it.get("image") and it.get("price")]
    print(f"{ranking['date']} {args.series or '全体'}: {len(items)}枚")
    for i, it in enumerate(items, 1):
        print(f"  {i:2d}. {it.get('card_id') or '-':8s} {it['name']} {it['rarity']}{' パラレル' if it['is_parallel'] else ''} {it['price']:,}円")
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
