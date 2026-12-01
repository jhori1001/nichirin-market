# カドソバ（日輪バトルスラッシュ）のランキング動画

Remotion で作る縦型（1080×1920、30fps）の「高額カード TOP10」動画。インスタのリール用。
作り方はアイカツのCM（`aikatsu-market/cm`）と同じ（声は VOICEVOX 春日部つむぎ、BGM は一から合成）。
デザインはサイトに合わせて黒×赤×金の和風（麻の葉の柄・火の粉）。

| 場面 | 中身 |
|---|---|
| intro | 日輪バトルスラッシュ 高額カード TOP10（4〜6位のカードを暗く伏せて「?」） |
| r10〜r2 | 順位 → カードの絵（パラレルは光の帯）→ 金額（駆け上がる）→ 名前と種類 |
| r1-tease | 「そして、第一位は……」太鼓の連打でためる |
| r1 | 白く光って登場、金の放射 |
| list | 10枚の一覧（保存してもらう用） |
| end | サイトのバナー・「カドソバ」で検索・kadosoba.com・注記（非公式、権利表記、VOICEVOX のクレジット） |

インスタは下（説明文）と右（いいね等）がアプリの表示で隠れるので、大事なものは上 150〜下 1560px に置く。

## いちばん早い作り方（2026-12-01〜）

```
tools/render_ranking.sh          # 全体の TOP10
tools/render_ranking.sh 3弾      # 3弾だけの TOP10（「3弾 高額カード TOP10（稼働直後の速報）」）
```

これ1本で、フォント・VOICEVOX・numpy・Remotion の準備 → 公開サイトの `/api/x-ranking.json` から順位とカードの絵
（`tools/make_ranking_data.py`。弾を指定したときは `by_series` の弾ごとの上位10件）→ 声と場面の長さ → BGM →
書き出し → 音量そろえ まで行い、`out/kadosoba-<弾 or all>-top<N>-<日付>.mp4` を作る（新しい環境で約4分）。
GitHub Actions も DB も使わない。相場の付いたカードが `MIN`（既定5）枚に満たないときは何も作らず終了コード 3。
弾を指定すると、題名が「3弾 高額カード TOP〇」、冒頭に「稼働直後の速報」、最後の注記に「稼働直後で出品が少なく、
値段は大きく動きます」が入る。枚数が10に満たなければ「TOP7」のように数に合わせる。

## 前の作り方（Actions のログ経由。公開サイトに出られない環境のとき）

1. 数字とカードの絵を取る: GitHub Actions の `video-ranking-data`（ランキング動画の素材）を実行する。
   公開サイトの `/api/x-ranking?n=10`（サイトのランキングと同じ計算）と、自前で配っているカード画像を
   ログに出すだけ（DBには触らない。作業環境からは公開サイトに出られないため）。
2. ログから `src/data.json`（`===JSON===` の中身）と `public/cards/<キー>.webp`（`===IMG …===` の base64）を作る。
   **カード画像はリポジトリに入れない**（`public/cards/` は .gitignore 済み）。取ったら、その実行のログは消す
   （`DELETE /repos/jhori1001/nichirin-market/actions/runs/<id>/logs`）。
3. ナレーションと場面の長さ: `VV=<VOICEVOX一式のフォルダ> python tools/make_narration.py`
   （VOICEVOX CORE 0.16.4 の Python 版・voicevox_onnxruntime 1.17.3・open_jtalk 辞書 1.11・0.vvm。
   すべて GitHub の各リリースから落とせる）。カード名の読みは `READING` に足す。
4. BGM・効果音: `python tools/make_bgm.py`（numpy が要る。timeline.json に合わせて作る）
5. フォント（OFL）: Dela Gothic One・Zen Kaku Gothic New（Bold/Black）を google/fonts から `public/fonts/` へ
6. 書き出し:
   ```
   npm install
   npx remotion render src/index.ts RankingTop10 out/ranking-raw.mp4
   ffmpeg -i out/ranking-raw.mp4 -c:v libx264 -crf 20 -preset slow -pix_fmt yuv420p \
     -af loudnorm=I=-14:TP=-1.5 -ar 48000 -c:a aac -b:a 192k -movflags +faststart out/kadosoba-top10.mp4
   ```

- 金額は「フリマで販売中の平均」。「実売」とは書かない。
- 冨岡義勇のプロモは2種類ある（キャンペーン版 P02-003・配布版 P01-004）。番号は `PROMO_NUMBER` に書いてある。

## 「前回からどれだけ動いた？」動画（2026-11-17〜、`RankingDiff`）

前回の動画を作った日のTOP10と今日を比べ、順位の入れ替わりと値動きをグラフで見せる（約25秒）。
流れ: 問いかけ（2秒）→ 順位の入れ替わりを線で → いちばん上がったカード（グラフ）→ 順位を落としたカード → 1位 → 「全カードのグラフはプロフィールのリンクから」。
**GitHub Actions も DB も使わない**（公開サイトの作り置きのページと、30分作り置きの /api/x-ranking を読むだけ）。

```
python tools/make_diff_data.py            # src/diff.json と src/snapshots/<今日>.json、public/cards/ の絵
VV=<VOICEVOX一式> <その venv の python> tools/make_diff_narration.py   # 台本・声・src/diff-timeline.json
python tools/make_diff_bgm.py             # public/audio/bgm-diff.wav
npx remotion render src/index.ts RankingDiff out/diff-raw.mp4
ffmpeg -i out/diff-raw.mp4 -c:v libx264 -crf 20 -preset slow -pix_fmt yuv420p \
  -af loudnorm=I=-14:TP=-1.5 -ar 48000 -c:a aac -b:a 192k -movflags +faststart out/kadosoba-diff.mp4
```

- 「前回」は `src/snapshots/` の一番新しい日（`--prev 2026-11-15` で指定もできる）。作るたびに今日の分が足される
- 値動きは「状態すべて・販売中の平均」で、出品が3件以上の日どうしだけを比べる（サイトの前日比・グラフと同じしきい値）。
  順位と見出しの金額はサイトのランキングどおり（出品が少ない日は売れた価格に切り替わるため、値動きの数字とは別）
