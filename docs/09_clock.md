# 毎朝7時までにサイトの相場を新しくする「時計役」（2026-12-19〜）

**いま動いているもの（2027-01-01〜）**: 7:00 ちょうどに、両方のサイトが一気に今日の値段に切りかわる（ユーザー指示「確実に7時に一気に更新できるように」）。

| 時刻（日本） | すること |
|---|---|
| 0:07 | Claude の予約が `scripts/morning_update.sh collect` を流す。相場集め3つ → アイカツの書き出し（1:00 ごろまで。失敗は1回やり直す）。公開はしない |
| 3:37 | 同じ `collect` をもう一度。0時の分が済んでいれば何もしない。失敗していたらここでやり直す |
| 6:41 | `scripts/morning_update.sh check`。まだ足りない分があれば済ませて、公開へ進む |
| 6:47 | `deploy-cloudflare` を `at=07:00` で呼ぶ。書き出しまで済ませて待ち、出す作業（約32秒）の分だけ早く始める。1/1 の試しでは狙った時刻の9秒前に切りかわった |
| 7:00 | 切りかわる。本番のページの日付が今日になったか確かめる |

- 0:00〜6:59 は、集め終わるたびの呼び出しや毎時の見回りでは公開しない（`deploy-cloudflare.yml` の check）。夜中に出したいときは `now=true`。frontend/ を push したときは時刻に関係なく出る
- 値段は0時台に集めたもの。**0:00 より前に集めると前の日の日付になる**ので、始めるのは必ず0時をすぎてから
- 7:00 に間に合わなかったら、集め終わりしだい出す。予約が両方止まった日も、7時以降の毎時の見回りが出す

下の Cloudflare の時計役は、まだ設定していない控えの案（Claude の予約をやめたくなったときに使う）。

ユーザー指示「毎日朝7時に更新必ずされるようにしたいな」。

GitHub Actions の決まった時刻の実行（schedule）は、混み具合で数時間〜半日遅れる（12/14〜12/16 は相場集めが 14〜22時台）。
そこで、時刻のずれない Cloudflare Workers（無料）の Cron Triggers から、GitHub に「いま動かして」（workflow_dispatch）と頼む。

| 時刻（日本） | Cron（UTC） | すること |
|---|---|---|
| 3:03 | `3 18 * * *` | カドソバの日次更新・アイカツの相場・アイカツのショップ価格を動かす（その夜にもう動いた分は頼まない） |
| 6:15 | `15 21 * * *` | 公開（deploy-cloudflare）を動かす → 6:20 ごろサイトに出る |
| 6:40 | `40 21 * * *` | 6:10 より後の公開が成功していなければ、もう一度動かす |

- プログラムは `cloudflare/clock/worker.js`
- GitHub 側の決まった時刻の実行は予備として残す。3つの相場集めには `guard` があり、18時間以内に成功した・動いている実行があれば何もしない（二重に集めない）
- 公開の毎時50分の見回り（deploy-cloudflare.yml の check）も、そのまま予備として動く
- 料金: Workers 無料（1日10万回まで、Cron は5個まで。使うのは1日3回・3個）。Actions はリポジトリが公開なので無料。Neon は集める回数が同じなので増えない

## 設定のしかた（ユーザーが画面で行う）

### 1. GitHub のトークンを作る
1. github.com → 右上のアイコン → Settings → いちばん下の Developer settings → Personal access tokens → **Fine-grained tokens** → Generate new token
2. Token name: `kadosoba-clock`／Expiration: いちばん長い期間（期限が来たら作り直す。下の「期限」）
3. Repository access: **Only select repositories** → `nichirin-market` と `aikatsu-market`
4. Permissions → Repository permissions → **Actions: Read and write**（ほかは触らない）
5. Generate token → 表示された文字列をコピー（この画面でしか見られない。どこにも貼らない・送らない）

### 2. Cloudflare に Worker を作る
1. dash.cloudflare.com → Workers & Pages → 作成（Create）→ Worker を作成（Hello World から）→ 名前 `kadosoba-clock` → デプロイ
2. 「コードを編集」→ 中身をすべて消して、`https://github.com/jhori1001/nichirin-market/blob/master/cloudflare/clock/worker.js` の中身（Raw）を貼る → デプロイ
3. 設定 → 変数とシークレット → 追加 → 種類「シークレット」、名前 `GH_TOKEN`、値に 1 のトークン → デプロイ
4. 設定 → トリガーイベント（Triggers）→ 追加 → Cron トリガー → `3 18 * * *`・`15 21 * * *`・`40 21 * * *` の3つ
5. プランが「Workers Free」になっていることを確かめる

### 3. 確かめる
次の朝、GitHub の Actions で、3時台に `workflow_dispatch` の相場集め、6:15 ごろに公開が動いているかを見る
（Worker の「ログ」でも `dispatch ...: 204` が出る）。

## 期限
fine-grained トークンには期限がある。期限が切れると時計役は動かなくなる（GitHub の予備の実行と毎時の見回りは動き続ける）。
期限の少し前に 1 をやり直し、3 の `GH_TOKEN` を入れかえる。
