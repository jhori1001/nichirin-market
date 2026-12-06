# SNS の自動投稿（2026-12-06〜）

## 投稿先のアカウント（ユーザー確定 2026-12-06）

| SNS | アカウント | 投稿するもの |
|---|---|---|
| Instagram | @kadosoba | アイカツ（リール。「フィードにも表示」オン） |
| TikTok | @kadosoba | アイカツ・カドソバ |
| YouTube | @bxhjcfyu | カドソバ（ショート） |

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
