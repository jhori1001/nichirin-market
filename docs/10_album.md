# アイカツのアルバムと LINE 連携（2027-01-01〜）

アイカツの「アルバム」（もっているカードと枚数）は、ふだんは見る人のブラウザの中だけに保存する。
LINE ログインをした人だけ、Cloudflare D1 にも保存して、機種変更しても戻せるようにする。

| もの | 場所 |
|---|---|
| 画面 | aikatsu-market `frontend/src/app/album`・`components/Album*.tsx`・`lib/album.ts` |
| サーバー | このリポジトリの `functions/aikatsu/api/[[path]].js`（kadosoba.com/aikatsu/api/〜 だけで動く） |
| 保存先 | Cloudflare D1 `kadosoba-album`（表は `cloudflare/album/schema.sql`） |
| 割り当て | `wrangler.toml`（ALBUM_DB） |
| 鍵 | GitHub の Secrets `LINE_CHANNEL_ID`・`LINE_CHANNEL_SECRET`（公開のときに Cloudflare へ渡す） |

## 最初の設定

1. LINE Developers（https://developers.line.biz/）にログインし、プロバイダー「カドソバ」を作る
2. 「LINEログイン」のチャネルを作る（アプリタイプは「ウェブアプリ」）
3. 「LINEログイン設定」のコールバックURLに `https://kadosoba.com/aikatsu/api/callback` を入れる
4. プライバシーポリシーのURLに `https://kadosoba.com/aikatsu/privacy` を入れる
5. チャネルを「公開」にする（「開発中」のままだと、作った人しかログインできない）
6. チャネルID・チャネルシークレットを、このリポジトリの GitHub の Secrets に入れる。**チャットやファイルには書かない**
7. D1 を作って表を入れ、番号を `wrangler.toml` に書く

## 約束

- LINE には `openid` だけを頼む。名前・アイコン・メールは受け取らない（増やすならプライバシーポリシーも直す）
- LINE の番号はそのまま保存しない（sha256）。**LINE のプロバイダーを作り直すと番号が変わり、みんなのアルバムが戻せなくなる**
- 鍵が無いあいだは、画面に「LINE連携は準備中です」と出て、端末だけの保存で使える
