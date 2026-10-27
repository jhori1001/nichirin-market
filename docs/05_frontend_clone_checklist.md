# カドソバのフロントエンドを新しいサイトに移植するときのチェックリスト

アイカツ図鑑(aikatsu-market)を作ったときに、見た目を「カドソバと同じに
して」と言われてから実際に揃うまで何度もやり直した。次に同じことを
するときは、ここに書いた数値をそのまま使えば一発で済むはず。

**鉄則: 似せて作らず、カドソバの実際のCSSの数値をそのまま写す。**
「だいたい同じ」に見えても、数値がちょっと違うだけで横に並べると
「全然違う」と言われる。感覚で近い値を置かない。

## 1. テーマは明るい固定。ダークモード対応を入れない

カドソバは `prefers-color-scheme: dark` の指定を一切持たない
（`globals.css` 冒頭のコメント「明るいテーマ固定・スマホ優先」）。
新しいサイトでダークモード用の配色を足すと、見る人の端末設定次第で
色味がまるで別サイトに見える。**最初からダーク対応は入れない。**

## 2. 価格の大見出し(`.price-hero`)

```css
.price-hero { font-size: 44px; font-weight: 800; line-height: 1.1; letter-spacing: -0.02em; }
@media (min-width: 520px) { .price-hero { font-size: 52px; } }
```

ただし**詳細ページの、画像の隣の狭い列に置くときだけ**819px以下で
28pxに詰める（後述の detail-hero 参照）。BigTile内ではさらに24px。
同じクラス名でも置き場所で大きさが変わる。

## 3. グラフ(`.chart-box`)の高さ — 場所によって全く違う

| 置き場所 | 高さ |
|---|---|
| 詳細ページの本グラフ（通常） | 260px（560px以上は340px） |
| 詳細ページの本グラフ（819px以下、画像の隣の狭い列） | 210px |
| BigTile内のミニグラフ | 190px |

**全部同じ高さにすると、BigTileのグラフが潰れて見える。** 最初の
アイカツ実装はBigTile側を110pxにしていて「グラフの大きさ全くちゃう」
と言われた。

## 4. グラフの目盛りの書き方 — denseモードを作る

カドソバの`PriceChart`は`dense`（または`narrow`）propを持ち、

- **通常（詳細ページ本体）**: `12,640円`のようにカンマ区切りの実数
- **dense（BigTileのミニグラフ）**: `1.3万`のように短縮表記、
  Y軸の幅も34px（通常は76px）

**一律で短縮表記にすると事故る。** 近い金額（例: 12,640円と13,100円）
が同じ「1.3万」に丸められて目盛りが重複表示になる
（`man.toFixed(1)`が同じ値になるため）。本グラフは必ず実数表示。

## 5. BigTile（絵+ミニグラフ入りの大きいタイル）の実寸

```css
.big-tile { width: min(340px, 86vw); }
@media (min-width: 720px) { .big-tile { width: 360px; } }

.big-tile-name { font-size: 16px; }
.big-tile-chips { margin: 0 0 8px; }
.big-tile-body { display: grid; grid-template-columns: 116px minmax(0,1fr); column-gap: 10px; }
.big-tile-panel { padding: 12px 12px 10px; }
.big-tile .price-hero { font-size: 24px; line-height: 1.2; }
.big-tile .stat-mini-row { margin-top: 8px; padding-top: 8px; }
.big-tile .stat-mini-value { font-size: 13px; }
.big-tile-chart { margin-top: 10px; padding: 10px 10px 4px; }
.big-tile-chart .chart-box { height: 190px; }
```

「詳細を見る→」(`.big-tile-more`)は**ただの文字リンクではなく、
背景色つきの光るボタン**（`::after`の斜めグラデーションを
`buy-shine`アニメーションで流す）。最初の実装はテキストリンクに
していて「文字の大きさグラフの大きさ全くちゃう」の一因になった。

## 6. 詳細ページの配置（`.detail-hero`）— スマホは画像を小さく横並び

**最初の実装はここを一番間違えた。** 狭い画面用のgrid-areas指定を
入れ忘れ、画像・価格パネル・グラフがそれぞれ全幅で縦に積まれてしまい
「カードデカすぎてグラフ下に配置されてる」と言われた。

```css
.detail-hero {
  display: grid;
  grid-template-columns: 132px minmax(0, 1fr);
  grid-template-areas:
    "head  head"
    "art   price"
    "buy   buy"
    "chart chart";
  column-gap: 12px;
  row-gap: 12px;
}
@media (min-width: 430px) { .detail-hero { grid-template-columns: 160px minmax(0, 1fr); } }
@media (min-width: 560px) { .detail-hero { grid-template-columns: 200px minmax(0, 1fr); column-gap: 18px; } }

/* 820px以上はPC向け。画像を左に大きく、右列に積む */
@media (min-width: 820px) {
  .detail-hero {
    grid-template-columns: 280px minmax(0, 1fr);
    grid-template-areas: "art head" "art buy" "art price" "art chart";
    column-gap: 24px;
  }
}

/* 画像の隣の狭い列に収めるため、819px以下は価格パネルを詰める */
@media (max-width: 819px) {
  .detail-hero .price-hero { font-size: 28px; line-height: 1.15; }
  .detail-hero .panel { padding: 10px 12px 12px; }
  .detail-hero .chart-box { height: 210px; }
}
```

**画像はgrid-rowの高さいっぱいに伸びるが、中身はアスペクト比で
決まる高さのまま上端に残る。** `.detail-art-col { align-self: center; }`
を必ず付ける（横向きの画像で特に目立つが、縦向きでも同じにする）。

## 7. 出品数/7日間/30日間（`.stat-mini-row`）— 狭いうちは縦並び

画像の隣の狭い列（50px程度の枠）に横3列を押し込むと潰れる。
**狭いうちは1項目1行の縦並び**にして、620px以上でだけ横3列にする。

```css
.stat-mini-row { display: flex; flex-direction: column; margin-top: 12px; padding-top: 10px; border-top: 1px solid var(--border); }
.stat-mini-item { display: flex; justify-content: space-between; padding: 4px 0; }
.stat-mini-item + .stat-mini-item { border-top: 1px dashed var(--border); }

@media (min-width: 620px) {
  .stat-mini-row { display: grid; grid-template-columns: repeat(3, minmax(0,1fr)); gap: 8px; }
  .stat-mini-item { display: block; padding: 0; border-top: none; }
}
```

## 8. 表面/裏面の切り替えボタン

選択中でも**塗りつぶしにしない**。薄い色の縁取りだけ。

```css
.art-sides button.current { border-color: var(--accent); background: var(--accent-soft); color: var(--accent-dark); }
```

拡大表示（`.lightbox-sides`、暗い背景の上）だけは白塗りでよい。

## 9. ホームの横流れカード（`.flow-tile`）

幅は**76px**（120pxなどにすると目立って大きい）。

## 10. 横向きカードの画像

ゲームによっては`card_type`のような種別フィールドが無く、カドソバの
`isLandscape() { return card.card_type === "support" }`をそのまま
使えないことがある。その場合は**保存済み画像の実寸（width > height）
をSQLで直接見る**方式にする（`card_images`テーブルにwidth/heightの
列があれば、それをカードのクエリにJOINして`is_landscape`として返す）。

一覧の箱は縦カードの形に揃えたまま`object-fit: contain`で全部見せ
（`.card-art.landscape img`）、詳細ページの単独表示だけ箱自体を
横長にする（`.detail-art.landscape`）。

## 11. Vercelのリージョンは、使うDBと必ず揃える

`vercel.json`の`regions`を他プロジェクトからコピーしただけで、
肝心のDB（Neonなど）のリージョンを合わせ忘れると、1リクエストごとに
太平洋を往復するような遅延が乗って「サイトがクソ重い」原因になる。
**新しいDBを作ったら、必ずVercelの実行リージョンをそのDBの
リージョンに合わせる**（か、最初からDBを同じリージョンに作る）。

## 12. 価格・グラフが本物のデータでないとき

**サンプルデータを「本物の相場」のように無表示で出さない。**
カード売買の判断材料になりうる数字を作り話で出すのは、見に来た人を
誤解させて実害につながる可能性がある（ユーザーから「注記なしで」と
頼まれても、ここだけは応じない）。価格を出す場所には必ず
「サンプルデータです」と明記する。

## 進め方そのものについての教訓

- **推測で近い値を置かない。** カドソバの該当ファイルを実際に開いて、
  数値をそのままコピーする。今回の「全然違う」の大半は、見た目の印象で
  似た値を置いたことが原因だった。
- **スクリーンショットを早めにもらう。** 「出品・取引の内訳」の表
  （SalesTable）は、スクショをもらうまで存在ごと見落としていた。
  文章の指示だけでは「何が足りないか」に気づけない。
- 1箇所直すたびに`next build`で確認してからpushする。
