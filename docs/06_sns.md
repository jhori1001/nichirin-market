# SNS の自動投稿（2026-12-06〜）

## 投稿先のアカウント（ユーザー確定 2026-12-06）

| SNS | アカウント | 投稿するもの |
|---|---|---|
| Instagram | @kadosoba | アイカツ（リール。「フィードにも表示」オン） |
| TikTok | @kadosoba | アイカツ・カドソバ |
| YouTube | @bxhjcfyu | カドソバ・アイカツ（ショート。アイカツは 2026-12-09〜、ユーザー指示） |

## 流れ

1. Claude の予約実行（3日に1回、アイカツとカドソバで日をずらす）が、kadosoba.com の作り置きのページから数字を読み、
   テーマを決めて動画（VOICEVOX:春日部つむぎ）と SNS ごとの投稿文を作る。Neon・GitHub Actions は使わない
2. Google ドライブ（xxtibisaraxx@gmail.com）の「SNS自動投稿/待ち」に置く
   - 1本ごとのフォルダ: video.mp4 / instagram.txt / tiktok.txt / youtube.txt（1行目がタイトル） / info.json
   - info.json: {"site":"aikatsu|kadosoba","platforms":[...],"post_at":"2026-12-08T20:00+09:00"}
3. muse（muse.ai、ブラウザを自動で操作する）が毎日 18:00 ごろ「待ち」を見て、post_at を過ぎたものを投稿し、
   「投稿済み」へ移して「記録.txt」に URL を足す。失敗したら「エラー」へ移して理由を書く

## muse が止まったときの代わり

1. Buffer（予約投稿サービス、無料で3アカウント）を muse に操作してもらう
2. Claude が公式 API で投稿: Instagram は投稿まで（Meta の開発者アプリと鍵が要る）、
   YouTube は非公開で上げるまで（審査前は公開できない）、TikTok は下書きまで
3. 動画と投稿文をスマホに届けて、手で投稿する

## 予約実行の手順（2026-12-06〜、毎日 12:17 JST に Claude が動く）

その日に作る形（ユーザー指示「毎回その日に作る形で」）。担当は `sns/make_post.py` が日付で決める
（2026-12-09 を起点に3日ごと: アイカツ → カドソバ → お休み）。Neon・GitHub Actions は使わない。

1. 両方のリポジトリを最新に: `git -C ~/nichirin-market pull` と `git -C ~/aikatsu-market pull`（無ければ setup.sh が取ってくる）
2. 準備: `bash sns/setup.sh`（VOICEVOX・Remotion・フォント。2回目からは数秒）
3. 作る: `python3 sns/make_post.py`。最後の行の JSON を見る
   - `{"skip": ...}` … お休みの日・作れるテーマが無い日。ドライブには何も置かない（ユーザーへの報告は1行）
   - `{"folder": ...}` … できた。次へ
4. 目で確かめる: フォルダの `check-*.png`（場面ごとの写真）を全部見る。
   文字が切れている・名前や金額がおかしい・カードの絵が出ていない、などがあれば**置かずに止めて報告**
5. Google ドライブ（xxtibisaraxx@gmail.com）の「SNS自動投稿/待ち」（フォルダID `1oFpBCjyHO-0jGkrbV4MmDHr1b175dtuY`）に、
   フォルダ名と同じフォルダを作り、`video.mp4`・`*.txt`・`info.json` を置く（`check-*.png` は置かない）。
   テキストは変換しない（disableConversionToGoogleType）。動画はファイル参照（sha256:…:パス）で上げる。
   Claude からドライブへ送れるのは1本7.5MBくらいまでなので、make_post.py が video.mp4 を7MBに縮めてある
   （元の大きさは video_full.mp4。ドライブには置かない。2026-12-07、ユーザー確認「この7MBで今後行こう」）
6. 記録を保存: `sns/history.json` と、増えた `cm/src/snapshots/*.json` を両方のリポジトリでコミットして push（`[skip ci]`）
7. ユーザーに日本語で報告: サイト・テーマ・取り上げたカードと数字・ドライブのフォルダのリンク

投稿は muse が、info.json の post_at（その日の 20:00）を過ぎたら行う。
Instagram は切り抜きを「元の画像（9:16）」にする（正方形のままだと上下が切れる。2026-12-06 の試しで起きた）。

テーマ（`sns/make_post.py` の THEMES。サイトごとに順番に回し、条件に合わなければ次へ）:
- アイカツ: diff14（この2週間でどう動いた？）→ chance（買うなら今がチャンス！？。TOP10 のうち7枚以上が30日の最高値より10%以上安いときだけ）→ diff7（この1週間で）→ since（稼働日に買ってたら、いまいくら？。2026-12-12〜。上がった3枚・下がった2枚・何枚中何枚上がったか）
- カドソバ: ranking（高額カード TOP10。今日の順位を snapshots に残す）→ diff（前回の順位からどう動いた？。3日以上あいて、6枚以上比べられるときだけ）
