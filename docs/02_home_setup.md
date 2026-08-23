# 家のPCで動かす手順

## なぜ家のPCなら解決するのか

会社PCでは、外向きの **5432番ポート（PostgreSQL）だけが遮断**されていました。

| ポート | 会社PC |
|---|---|
| 443 (HTTPS) / 22 (SSH) / 587 (メール) / 53 (DNS) | 通る |
| **5432 (PostgreSQL)** | **遮断** |

社外のデータベースへ勝手に接続できないようにする、意図的なセキュリティ設定です。
家のPCにはこの制限が無いので、**当初やりたかった構成がそのまま実現できます**。

```
GitHub Actions ──毎日02:00──> Neon(クラウドDB)  ← PCの電源に関係なく更新される
                                    ↑
                              家のPCで画面を見る（見たいときだけ起動）
```

これで「**PCが起動していなくても毎日更新される**」が達成できます。

---

## 用意するもの（家のPCに）

| | 入手先 | 確認コマンド |
|---|---|---|
| Git | https://git-scm.com/ | `git --version` |
| Python 3.12以上 | https://www.python.org/downloads/ | `py -3 --version` |
| Node.js 20以上 | https://nodejs.org/ | `node --version` |

PostgreSQL は**入れなくて構いません**（クラウドのものを使うため）。

---

## 手順

### 1. リポジトリを取ってくる

GitHubの認証が必要です（プライベートリポジトリのため）。

```bash
winget install GitHub.cli
```

```bash
gh auth login
```

ブラウザが開くので `jhori1001` でログインしてください。そのあと:

```bash
cd $HOME\Documents
```

```bash
gh repo clone jhori1001/nichirin-market
```

### 2. Neonの接続文字列を用意する

https://console.neon.tech → プロジェクト `kimetsu` → 左上の緑の **Connect** →
**コネクションプーリングをOFF** にして「抜粋をコピー」。

`postgresql://neondb_owner:パスワード@ep-....us-east-2.aws.neon.tech/neondb?sslmode=require`

### 3. セットアップを実行する

```bash
cd nichirin-market
```

```bash
.\scripts\setup.ps1
```

接続文字列を聞かれるので貼り付けてください。あとは自動で進みます。

1. Python仮想環境を作って依存パッケージを入れる
2. `backend\.env` を作る（**`postgresql+psycopg://` への書き換えも自動**）
3. クラウドDBにテーブルを作る
4. カードマスタ60枚を取り込む（`backend/data/card_master_seed.csv` から）
5. カード画像120枚を取得する（数分かかります）
6. 画面をビルドする

> **このPCにDBを置きたい場合**は `.\scripts\setup.ps1 -LocalPostgres` を使ってください。
> PostgreSQLのZIP版のダウンロードから初期化までやります。

### 4. 起動して確認する

```bash
.\scripts\start-local.ps1
```

http://localhost:3000 が開けば成功です。

### 5. GitHub Actions に接続情報を渡す

これで**PCの電源に関係なく毎日更新される**ようになります。

```bash
gh secret set DATABASE_URL
```

貼り付けを求められたら、`postgresql+psycopg://` に書き換えた接続文字列を入力してください。
（`backend\.env` の `DATABASE_URL=` の後ろをそのままコピーすれば確実です）

動作確認:

```bash
gh workflow run "日次更新"
```

```bash
gh run watch
```

最後に `カード 60 / 販売中 200 / ...` のように出れば成功です。以降は毎日02:00に自動実行されます。

### 6. ログオン時に自動起動させる（任意）

家のPCを開いたとき、勝手にサイトが立ち上がるようにする場合:

```bash
$p = (Resolve-Path .\scripts\start-local.ps1).Path
$a = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$p`""
$t = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
Register-ScheduledTask -TaskName "NichirinMarket-StartSite" -Action $a -Trigger $t
```

**日次更新のタスクは登録しないでください。** GitHub Actions と二重になり、
Yahoo!フリマに1日2回アクセスすることになります。

---

## 会社PCはどうするか

クラウドDBには接続できないので、選択肢は2つです。

| | 内容 |
|---|---|
| **そのままにする** | 会社PCはローカルDBで動き続けます。データは家のクラウド側と別々になります |
| **止める** | 下記でタスクを解除。Yahoo!フリマへの重複アクセスも無くなります |

```bash
Get-ScheduledTask -TaskName "NichirinMarket-*" | Unregister-ScheduledTask -Confirm:$false
```

**家に移すなら、会社PCの日次タスクは止めることを勧めます。** 同じデータを2箇所から取りに行く意味がないためです。

---

## 今あるデータ（2日分）を引き継ぐか

会社PCには 8/22・8/23 の相場データがあります（`D:\nichirin-backup\*.sql`）。

**引き継がなくて構いません。** カードマスタ60枚はリポジトリに入っているので自動で復元され、
出品データは初回実行で取り直されます。失うのは2日分の「販売中の最安値」の記録だけです。

どうしても引き継ぎたい場合は、`D:\nichirin-backup\` のSQLファイルを家のPCへ持っていき:

```bash
$env:CLOUD_DB = "接続文字列"
```

```bash
D:\pgsql\bin\psql.exe "-vON_ERROR_STOP=1" -f 持ってきたファイル.sql -d $env:CLOUD_DB
```

---

## うまくいかないとき

| 症状 | 対処 |
|---|---|
| `setup.ps1` が「Python 3.12以上が見つかりません」 | Python をインストールし、PowerShellを開き直す |
| マイグレーションで `connection failed` | 接続文字列が `postgresql://` のまま。`postgresql+psycopg://` に直す |
| 5432に繋がらない | 家のルーターやセキュリティソフトが塞いでいないか確認。会社PCと同じ症状なら同じ原因 |
| 画面が真っ白 | `cd frontend; npm run build` を実行してから起動し直す |
| Actionsが失敗する | `gh run view --log` でログを確認。`DATABASE_URL` の書式がほぼ原因です |
