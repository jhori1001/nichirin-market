# クラウド移行手順（PCが起動していなくても更新する）

## これで何が変わるか

| | 今 | 移行後 |
|---|---|---|
| データ更新 | このPCのタスクスケジューラ | **GitHub のサーバー**（PCの電源に関係なく毎日22:40） |
| データの置き場所 | `D:\pgdata`（このPC） | **クラウドのPostgreSQL** |
| 画面を見る | このPCで `start-local.ps1` | 同じ（接続先がクラウドDBに変わるだけ） |
| 費用 | 0円 | **0円**（無料枠内） |

**画面（サイト）はクラウドに置きません。** 更新だけをクラウドに移し、閲覧は今までどおりこのPCで行います。
こうするとカード画像をネットに公開せずに済み（公式の著作物なので）、作業も最小で済みます。

---

## あなたにやっていただくこと（4ステップ）

私にはアカウント作成とパスワードの取り扱いができないため、ここだけお願いします。

### ステップ1: クラウドDBを作る（5分）

**[Neon](https://neon.tech)** を推奨します（PostgreSQL専用・無料枠0.5GB・接続文字列をコピーするだけ）。

1. https://neon.tech でサインアップ（GitHubアカウントでログインできます）
2. 新しいプロジェクトを作成
   - リージョンは **Asia Pacific (Singapore)** など日本に近いものを選ぶ
   - データベース名は `nichirin` にしておくと分かりやすいです
3. 表示される **接続文字列（Connection string）** をコピーする
   - `postgresql://ユーザー名:パスワード@ep-xxxx.ap-southeast-1.aws.neon.tech/nichirin?sslmode=require` の形

> Supabase でも構いません。その場合は Settings > Database の
> 「Connection string」（Session mode）を使ってください。

**この接続文字列はパスワードそのものです。私に貼らないでください。**

### ステップ2: 今のデータをクラウドへ移す（3分）

PowerShell で、接続文字列を環境変数に入れてからスクリプトを実行します。

```bash
$env:CLOUD_DB = "ステップ1でコピーした接続文字列"
```

```bash
.\scripts\migrate-to-cloud.ps1
```

ローカルDBをダンプして流し込み、**件数が一致するか突き合わせて確認**します。
「一致しました」と出れば成功です。バックアップは `D:\nichirin-backup\` に残ります。

### ステップ3: GitHubにリポジトリを作って上げる（10分）

1. GitHub で **プライベート**リポジトリを新規作成（名前は `nichirin-market` など）
2. このフォルダを push する

```bash
cd "C:\Users\jhori1\Desktop\個人サイト関係\個人用\nichirin-market"
```

```bash
git init
```

```bash
git add . && git commit -m "初回コミット"
```

```bash
git remote add origin https://github.com/あなたのユーザー名/nichirin-market.git
```

```bash
git branch -M main && git push -u origin main
```

`.gitignore` で `.env`・カード画像・`node_modules` は除外済みなので、
**パスワードや画像はアップロードされません**（`git status` で確認できます）。

### ステップ4: GitHubに接続情報を登録する（3分）

リポジトリの **Settings > Secrets and variables > Actions > New repository secret** で2つ登録します。

| 名前 | 値 |
|---|---|
| `DATABASE_URL` | ステップ1の接続文字列の `postgresql://` を **`postgresql+psycopg://` に書き換えたもの** |
| `CRAWLER_UA` | `NichirinMarketBot/0.1 (personal card price tracker; contact: あなたのメール)` |

> `postgresql+psycopg://` にするのは、このアプリが使っている接続ドライバを指定するためです。
> 書き換えを忘れると接続エラーになります。

---

## 動作確認

リポジトリの **Actions** タブ →「日次更新」→ **Run workflow** で手動実行できます。

うまくいくと、最後のステップにこう出ます。

```
カード 60 / 販売中 200 / 売却済み 0 / 相場 0
```

以降は毎日22:40（日本時間）に自動で走ります。

### 成功したら、ローカルの日次タスクを止めてください

**両方動いていると Yahoo!フリマに1日2回アクセスすることになります**（相手に迷惑なので避けます）。

```bash
Unregister-ScheduledTask -TaskName "NichirinMarket-DailyUpdate" -Confirm:$false
```

サイト起動のタスク（`NichirinMarket-StartSite`）はそのままで大丈夫です。

### 画面の接続先を切り替える

`backend\.env` の `DATABASE_URL` を、クラウドのもの（`postgresql+psycopg://...`）に書き換えます。
これで、PCで画面を開いたときにクラウドの最新データが表示されます。

---

## 想定される問題

| 症状 | 原因と対処 |
|---|---|
| Actions で `connection failed` | `DATABASE_URL` が `postgresql://` のまま。`postgresql+psycopg://` に直す |
| Actions で Yahoo!フリマが 403 / 空になる | **GitHubのサーバーは海外にある**ため、弾かれる可能性があります。こうなったらクラウド移行は諦めて、ローカルのタスクに戻すのが現実的です |
| 実行時刻がずれる | GitHub Actions のcronは**数分〜30分ほど遅れる**ことがあります（混雑時はスキップも）。日次なので実害はありません |
| 無料枠を超える | プライベートリポジトリのActionsは月2,000分。この処理は1回5分・月150分程度なので十分収まります |

**海外IPで弾かれるかどうかは、実際にやってみないと分かりません。** ステップ4まで終わったら手動実行して確認してください。
結果を教えていただければ、こちらで対処します。

---

## 元に戻したいとき

`backend\.env` の `DATABASE_URL` をローカル（`@localhost:5433`）に戻し、
日次タスクを再登録すれば元通りです。ローカルDBは消していないので、データもそのまま残っています。
