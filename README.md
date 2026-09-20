# 日輪バトルスラッシュ カード相場サイト

『鬼滅の刃 日輪バトルスラッシュ』のカード相場を毎日記録・可視化する個人用Webサービス。

設計の全文とリスク分析は **[docs/00_design.md](docs/00_design.md)** を参照してください。
まだ手を付けていないことは **[docs/03_todo.md](docs/03_todo.md)** にまとめてあります。
いつ何を変えたかは **[docs/04_changelog.md](docs/04_changelog.md)** に残しています（変更したら必ず追記する）。

現在の実装状況: **Phase 4（Web画面）まで完了 ／ Yahoo!フリマの自動追跡が稼働中**

| Phase | 内容 | 状態 |
|-------|------|------|
| 1 | Docker環境 / DBスキーマ / KONAMI収集 / 画像DL / 管理API | 実装済み |
| 1.5 | カードID・カード名のCSV入力 | **完了（60/60）** |
| 2 | **Yahoo!フリマの自動追跡** / 商品判定 / 外れ値除去 / 相場計算 / 日次保存 | 実装済み |
| 3 | 駿河屋 買取価格 | 未着手 |
| 4 | Next.js 画面（ダッシュボード / 一覧 / 詳細 / グラフ / 管理） | 実装済み |
| 5 | 毎日02:00の自動実行（Windowsタスクスケジューラ） | 実装済み |
| 6 | 管理画面 / ランキング | 未着手 |

---

## 0. 起動する（このPCは構築済み・Docker不要）

Docker は使っていません。会社PCへの影響を最小にするため、**インストーラも管理者権限も使わない構成**にしてあります。

| 使っているもの | 場所 | 備考 |
|---|---|---|
| PostgreSQL 16.15 | `D:\pgsql`（本体） / `D:\pgdata`（データ） | ZIP版を展開しただけ。レジストリもサービスも使っていません |
| Python 3.12.13 | `D:\nichirin-venv` | このPCに元から入っている Python を使用 |
| カード画像 | `nichirin-market\storage\cards`（Cドライブ / 31MB） | |

DB は **port 5433 / localhost 限定**で起動します（既定の5432を避け、外部からは接続できません）。
消したいときは `D:\pgsql` `D:\pgdata` `D:\nichirin-venv` の3フォルダを削除するだけです。

### 起動

```bash
cd "C:\Users\jhori1\Desktop\個人サイト関係\個人用\nichirin-market"
```

```bash
.\scripts\start-local.ps1
```

PostgreSQL → API → 画面 の順に立ち上がります。

| URL | 内容 |
|---|---|
| http://localhost:3000 | **画面（フロントエンド）** |
| http://localhost:8000/docs | API仕様（Swagger UI） |

### 停止

```bash
.\scripts\stop-local.ps1
```

PostgreSQL は `pg_ctl` で正しく止めます（プロセスを強制終了するとデータが壊れることがあるため）。

### ローカル実行時のコマンド読み替え

このREADMEの `docker compose exec api python -m ...` は、ローカル実行では次のように読み替えます。

```bash
cd "C:\Users\jhori1\Desktop\個人サイト関係\個人用\nichirin-market\backend"
```

```bash
D:\nichirin-venv\Scripts\python.exe -m app.jobs.crawl_konami
```

DBを直接見るときは `docker compose exec db psql ...` の代わりに:

```bash
D:\pgsql\bin\psql.exe -h localhost -p 5433 -U nichirin -d nichirin
```

パスワードは `backend\.env` の `DATABASE_URL` に書いてあります。

---

## 1. Docker で動かす場合（別の選択肢）

将来サーバに載せるときや、別のPCで動かすときはこちらが使えます。Docker Desktop は
従業員251名以上の企業での業務利用に有償サブスクリプションが必要な点に注意してください。

```bash
copy .env.example .env
```

```bash
docker compose up -d --build
```

DBマイグレーションは `api` コンテナが自動で流します。`.env` の `CRAWLER_CONTACT` と
`CRAWLER_USER_AGENT` は**自分の連絡先に書き換えてください**（UAを偽装しないことがトラブル回避になります）。

---

## 2. Phase 1: KONAMI公式カードリストの取り込み

```bash
docker compose exec api python -m app.jobs.crawl_konami
```

処理内容:

1. 公式カードリストを **ファセット総当たり** で取得
   （`card_type` × `rare` × `battle` × `part` の絞り込みPOSTを組み合わせ、
   HTMLに書かれていないレアリティ・バトルタイプ・収録弾を集合演算で復元します）
2. `cards` テーブルへ upsert（キーは `konami_image_key` = 公式画像URLの `c=` 値）
3. 公式から消えたカードは `is_active=false`（行は削除しません）
4. カード画像を `storage/cards/` に保存（`Last-Modified` が変わっていなければ再取得しません）
5. `batches` / `crawl_logs` に実行結果を記録

期待される結果（2026-08-21 時点の実測ベース）:

```
fetched             : 60      ← バトル45 + サポート15
created             : 60      ← 初回のみ。2回目以降は0
images_downloaded   : 120     ← 表裏 60×2
```

オプション:

```bash
docker compose exec api python -m app.jobs.crawl_konami --dry-run
```

`--skip-images`（画像を落とさない）、`--skip-facets`（レアリティ等の取得を省く）も使えます。
所要時間の目安: ファセット込みで約1分＋画像120枚で約2分。

---

## 3. Phase 1.5: カードマスタ（完了済み）

**KONAMI公式サイトのHTMLには、カードID（A01-001）とカード名が1文字も含まれていません。**
文字はすべてカード画像に焼き込まれています（詳細は docs/00_design.md の R-2）。

**この作業は完了済みです。** `backend/data/card_master_seed.csv` に60枚ぶんが入っているので、
DBを立てたら取り込むだけです。

```bash
docker compose exec api python -m app.jobs.master_csv import
```

`マスタ整備率: 60/60` と出れば完了です。`card_id` が未入力のカードは
**Phase 2 の価格収集の対象外**になります（誤ったキーで誤ったデータを集めないため）。

### どうやって作ったか

**カード番号とカード名は「表面」ではなく「裏面」に印字されています。** 表面にあるのは
レアリティ（右下）とステータスだけで、番号はどこにもありません。裏面には右上に `A01-018`、
中央にカード名が明記されているため、裏面画像から読み取りました。

- バトルカードの裏面は**縦向き 600×870**で、カード番号は右上、カード名は上部中央
- サポートカードの裏面は**横向き 870×600**で、カード番号とレアリティは右下、カード名は右端に縦書き
- **パラレル版は表面右下のレアリティ表記が `UR＊`**（通常版は `UR`）。1弾では
  A01-002 / A01-004 / A01-008 / A01-010 の4枚のみで、すべてURです

読み取り結果は次の2点で検証しています。

1. `A01-001` 〜 `A01-060` が**重複なく1回ずつ**揃っていること
2. カード面から読んだレアリティが、**絞り込みPOSTで得たレアリティと60枚すべて一致**すること

### 新しい弾が出たとき

`crawl_konami` が新カードを自動検出します（`konami_image_key` が新規なら新カード）。
その差分だけ CSV に追記してください。手順は次のとおりです。

```bash
docker compose exec api python -m app.jobs.master_csv export
```

`card_id` / `name` / `is_parallel` の3列だけを埋めて（他の列は自動取得済み）、取り込みます。

```bash
docker compose exec api python -m app.jobs.master_csv import
```

`konami_image_key` は主キーなので**絶対に編集しないでください**。

---

## 4. Phase 2: Yahoo!フリマから相場を取る

### なぜ Yahoo!フリマなのか（メルカリではなく）

実際に両方を取得して比較しました。

| | メルカリ | Yahoo!フリマ |
|---|---|---|
| 検索結果HTML | 空の枠だけ。**価格0件** | **サーバー側で描画済み。1ページ100件** |
| 埋め込みデータ | なし | `__NEXT_DATA__` に構造化JSON |
| データの在処 | 内部API `/v1/ /v2/` … **robots.txt が明示的に禁止** | 検索・商品ページとも**禁止されていない** |

メルカリは、価格を取る唯一の経路がメルカリ自身の robots.txt で拒否されているため、
規約内で自動取得する方法が存在しません（公式APIはショップ運営者向けで相場検索の機能がない）。
そのため Yahoo!フリマ に切り替えました。

### 成約価格をどうやって取るか

Yahoo!フリマも「売却済みだけの絞り込み検索」は禁止されています（`Disallow: /search/*?*sold=`）。
そこで**禁止パスを一切踏まない追跡方式**をとっています。

```
毎日
 ├ 1. 販売中の出品を記録する            … /search/<キーワード>（許可）
 ├ 2. 前日あったのに消えた出品を洗い出す  … DBだけで完結
 ├ 3. その出品の個別ページを確認する      … /item/<id>（許可）
 └ 4. 売れていれば成約価格として確定する
```

`app/collectors/yahoo_flea.py` の `ALLOWED_SEARCH_PARAMS` で、禁止パラメータは
**送信前に機械的に弾く**ようにしてあります（テストで固定済み）。

**制約**: 運用開始日より前の履歴は取れません。使える相場になるまで1〜2週間、
信頼度「高」（20件以上）に届くには1ヶ月程度かかります。
それまでの目安として、**販売中の最安値**を画面に併記しています。

### カードの状態（完美品 / 傷あり）

同じカードでも状態で価格が大きく変わるため、**相場を状態別に集計しています**。
混ぜて1つの中央値にすると実態とずれます（実例: A01-002 は完美品5,600円・傷あり4,500円）。

| 区分 | Yahoo!フリマの状態 |
|---|---|
| **完美品** | 新品、未使用 / 未使用に近い / 目立った傷や汚れなし |
| **傷あり** | やや傷や汚れあり / 傷や汚れあり / 全体的に状態が悪い |
| 状態不明 | 上記以外（相場計算では「すべて」にのみ含める） |

`daily_prices` は **(カード, 日付, ソース, 状態)** の単位で保存され、
画面では 完美品 / 傷あり / すべて をタブで切り替えられます。一覧のタイルは**完美品の価格**を表示します。

線引きは設定で変えられます（変更後、翌日の走査で全出品が付け直されます）。

```bash
curl -X POST http://localhost:8000/api/admin/settings -H "Content-Type: application/json" -d "{\"key\":\"condition.mint_grades\",\"value\":[\"new\",\"used10\"]}"
```
### 4-1. 実行する

**毎日02:00に自動実行されるので、普段は何もする必要はありません。** 手で流したいときは:

```bash
cd "C:\Users\jhori1\Desktop\個人サイト関係\個人用\nichirin-market\backend"
```

```bash
D:\nichirin-venv\Scripts\python.exe -m app.jobs.track_yahoo_flea
```

内部でこの順に処理します。

1. カードごとに Yahoo!フリマ を検索（キーワードは `A01-001 竈門炭治郎 日輪バトルスラッシュ` の形）
2. `matching.evaluate` でスコアリング（カードID一致+60 / カード名+20 / レアリティ+10 /
   セット-50 / まとめ-50 / コンプ-50 / **別カードID-100**）
3. **しきい値70点未満は除外**。パラレル区分とレアリティの取り違えは即除外
4. `sale_listings` に upsert。1つの出品が複数カードにヒットした場合は
   **判定スコアが高いカードが勝つ**（後から走査したカードに奪われないようにするため）
5. 消えた出品の個別ページを確認し、売れていれば `listing_status='sold'` に確定
6. 売却済みを新しい順に最大30件取り、**IQR法＋中央値の50〜200%ガード**で外れ値を除去
7. **中央値を「現在相場」** として `daily_prices` に保存（販売中の最安値も併記）

主なオプション:

```bash
D:\nichirin-venv\Scripts\python.exe -m app.jobs.track_yahoo_flea --card A01-001
```

`--scan-only`（販売中の記録だけ）、`--resolve-only`（消えた出品の確認だけ）、
`--max-pages N`（1カードあたりの検索ページ数）も使えます。

所要時間の目安: 60枚で約4分（リクエスト間隔3秒 × 38回）。

### 4-2. 手入力でデータを足す（任意）

自分で調べた成約価格をCSVで足すこともできます。`backend/data/sales_import.csv` が記入用、
`backend/data/card_list_reference.csv` に60枚ぶんのカードIDと検索キーワードがあります。
必須列は `card_id` と `price` だけですが、`title` を入れると判定精度が上がります。

```bash
D:\nichirin-venv\Scripts\python.exe -m app.jobs.collect_prices --csv data/sales_import.csv
```

取り込んだ行は `source='manual'` として、Yahoo!フリマのデータとは別に集計されます。

### 4-3. 結果を見る

```bash
curl "http://localhost:8000/api/cards/A01-001"
```

```bash
curl "http://localhost:8000/api/cards/A01-001/prices?range=30d"
```

**どの商品がなぜ落ちたか**を確認する（判定のチューニングに使います）:

```bash
curl "http://localhost:8000/api/cards/A01-001/sales?include_excluded=true"
```

`breakdown` に理由別の件数（`adopted` / `other_card` / `bulk` など）が出ます。

### 4-4. しきい値を調整する

すべての閾値はDB（`app_settings`）にあり、コードに直書きしていません。

```bash
curl http://localhost:8000/api/admin/settings
```

採用件数が集まらないときは、しきい値を70から60に下げます。

```bash
curl -X POST http://localhost:8000/api/admin/settings -H "Content-Type: application/json" -d "{\"key\":\"matching.score_threshold\",\"value\":60}"
```

変更後は `--recompute-only` で再計算してください。

---

## 5. Phase 4: 画面

**http://localhost:3000**

スマホ優先・明るいテーマで作っています。OSがダークテーマでも暗くなりません。

| ページ | URL | 内容 |
|---|---|---|
| ホーム | `/` | 枚数・追跡中の出品数・最終更新、ランキング3種 |
| カード | `/cards` | **カード画像のグリッド**。検索・レアリティ/種別チップ・並び替え |
| カード詳細 | `/cards/A01-001` | 大きいカード画像、相場と前日比、価格推移グラフ、出品・成約の内訳 |
| 管理 | `/admin` | バッチ履歴、失敗ログ、マスタ未整備カード |

### 設計の考え方

- **一覧はカードそのものを主役に**しています。細かい数字（平均・最安・採用件数・除外理由など）は
  カードをタップした先の詳細ページに置いています
- スマホでは**下部タブバー**、PCでは上部ナビに切り替わります
- 絞り込みは横スクロールのチップ。入力欄は16px以上にして iOS の自動ズームを防いでいます
- `env(safe-area-inset-*)` でノッチ・ホームバーを避けています
- iPhoneで「ホーム画面に追加」するとアプリのように全画面で開きます

### 画像について

公式のカード画像は1枚300〜450KBあり、60枚並べると25MB近くになります。
そのため **API側でサムネイルを生成してキャッシュ**しています。

```
GET /api/images/<konami_image_key>?side=front&w=400
```

初回アクセス時に `storage/thumbs/` に作られ、以降はそれを返します（幅400pxで1枚60〜90KB）。
`crawl_konami` の実行時にもまとめて生成されるので、新しいカードが増えても自動で作られます。

### フロントだけ単体で動かす場合

```bash
cd frontend
```

```bash
npm run dev
```

| 環境変数 | 用途 |
|---|---|
| `API_BASE_URL` | サーバコンポーネントからAPIを叩くURL |
| `NEXT_PUBLIC_API_BASE` | ブラウザが画像を取りにいくURL |

---
## 5.5 自動実行

Windows のタスクスケジューラに2つ登録してあります。

| タスク名 | いつ | 何をするか |
|---|---|---|
| `NichirinMarket-DailyUpdate` | 毎日 **02:00**（PCが落ちていた日は**次に起動したとき**） | データ更新: PostgreSQL起動 → KONAMI確認 → Yahoo!フリマ追跡 → 相場計算 |
| `NichirinMarket-StartSite` | **Windowsログオン時**（30秒後） | サイト起動: PostgreSQL / API / 画面 |

ログは `logs/daily-YYYYMMDD.log`（30日で自動削除）。

状態を見る:

```bash
Get-ScheduledTask -TaskName "NichirinMarket-*" | Get-ScheduledTaskInfo
```

今すぐ1回流す:

```bash
Start-ScheduledTask -TaskName "NichirinMarket-DailyUpdate"
```

やめる:

```bash
Get-ScheduledTask -TaskName "NichirinMarket-*" | Unregister-ScheduledTask -Confirm:$false
```

### 起動待ちの注意（過去に踏んだ不具合）

PCを再起動した直後、PostgreSQL はポートが開いていても復旧処理中で
`FATAL: the database system is starting up` を返して接続を拒否します。
当初ポートの有無だけで判定していたため、**両方のジョブが接続エラーで落ちているのに
タスクは「成功」と表示される**状態になっていました。

現在は次のように直してあります。

- ポートではなく `pg_isready` で**実際に接続できるまで**最大120秒待つ
- ジョブが1つでも失敗したらスクリプトが**終了コード1**で終わる
  （タスクスケジューラの「前回の実行結果」で失敗に気づける）

### PCが起動していない時間帯について

このPC上で動いているため、電源が入っていない時間は動きません。
落ちていた日は次に起動したときに自動で追いつきます（実測で確認済み）。
24時間止めずに動かすには、クラウド（GitHub Actions + 無料Postgres 等）に移す必要があります。

---
## 6. テスト

判定ロジックと相場計算はDBに依存しない純粋関数なので、単体テストで固定してあります。

```bash
docker compose exec api pytest
```

`73 passed` と出れば期待どおりです。しきい値や除外ルールを変更した場合、
意図せず挙動が変わっていればここで検出されます。

| テストファイル | 固定している挙動 |
|---|---|
| `tests/test_normalize.py` | カードIDの表記ゆれ、レアリティ誤検出の抑制、枚数抽出、パラレル表記 |
| `tests/test_matching.py` | しきい値70の境界、別カードID優先、否定文脈、パラレル/レアリティ即除外 |
| `tests/test_pricing.py` | IQR除去、中央値レシオガード、少数サンプルのスキップ、前日比 |
| `tests/test_price_source.py` | CSVパース、価格・日付の表記ゆれ、external_id の安定性 |
| `tests/test_pipeline.py` | CSV→判定→除外→相場計算の通し |

---

## 7. 使えるAPI

| Method | Path | 内容 |
|--------|------|------|
| GET | `/api/health` | 死活確認 |
| GET | `/api/cards` | カード一覧（`q` `series` `rarity` `card_type` `is_parallel` `sort` `page` `per_page`） |
| GET | `/api/cards/{identifier}` | カード詳細（`A01-001` / `konami_image_key` / 内部ID のいずれでも可） |
| GET | `/api/cards/{identifier}/prices` | グラフ用の価格推移（`range` は 7d / 30d / 90d / all） |
| GET | `/api/cards/{identifier}/sales` | 成約明細と除外理由の内訳（`include_excluded=true` で除外分も） |
| GET | `/api/admin/batches` | バッチ実行履歴 |
| GET | `/api/admin/logs?status=failed` | 取得エラーの詳細 |
| GET | `/api/admin/master/status` | マスタ未整備カード一覧 |
| POST | `/api/admin/master/export` / `import` | カードマスタCSV入出力 |
| POST | `/api/admin/import/sales` | 成約価格CSVをアップロードして取り込む |
| POST | `/api/admin/compute-prices` | 日次相場を再計算 |
| GET/POST | `/api/admin/settings` | 閾値の参照・変更 |
| POST | `/api/admin/recrawl` | 再取得（targets に konami / prices を指定） |
| GET | `/storage/cards/xxxx_front.webp` | 保存したカード画像 |

`sort` に指定できる値: `card_id` / `price_desc` / `price_asc` / `change_desc` / `change_asc` /
`buyback_desc` / `recent`

---

## 8. エラーが出たときの確認方法

### 起動しない

```bash
docker compose logs api --tail 100
```

- `could not translate host name "db"` → DBがまだ起動中。20秒ほど待って `docker compose restart api`
- `alembic: command not found` → イメージが古い。`docker compose build --no-cache api`
- ポート競合（`port is already allocated`）→ `.env` の `API_PORT` / `POSTGRES_PORT` を変更

### 公式からの取得が0件になる

```bash
docker compose exec api python -m app.jobs.crawl_konami --dry-run
```

`1枚も取得できませんでした。HTML構造の変更を疑ってください。` と出た場合、
公式サイトのHTML構造が変わった可能性があります。確認箇所は
`backend/app/collectors/konami.py` の `_parse_entries()`（`div.cardset` と `ul.card li img` を見ています）。

生HTMLを保存して確認する:

```bash
curl -A "NichirinMarketBot/0.1" -o konami.html "https://p.eagate.573.jp/game/kimetsu/bslash/card/index.html"
```

### 相場が「相場データなし」のままになる

順に確認してください。

1. そのカードの `card_id` が入っているか → `/api/admin/master/status`
2. CSVの `card_id` が DB の `card_id` と一致しているか（`A01-001` 形式。全角でも自動補正されます）
3. 商品が判定で落ちていないか → `/api/cards/A01-001/sales?include_excluded=true`
   - `low_score` が多い → `title` にカードIDが入っていない可能性。しきい値を下げるか title を補う
   - `parallel_mismatch` が多い → `cards.is_parallel` の設定を確認
   - `rarity_mismatch` が多い → `cards.rarity` か商品タイトルのレアリティ表記を確認

### バッチの失敗原因を追う

```bash
curl "http://localhost:8000/api/admin/logs?status=failed"
```

`batches.status` が `partial` のときは、一部のカードだけ失敗しています（バッチ全体は完走しています）。

### DBを直接見る

```bash
docker compose exec db psql -U nichirin -d nichirin -c "SELECT card_type, rarity, count(*) FROM cards GROUP BY 1,2 ORDER BY 1,2;"
```

```bash
docker compose exec db psql -U nichirin -d nichirin -c "SELECT c.card_id, d.date, d.median_price, d.sample_count, d.confidence FROM daily_prices d JOIN cards c ON c.id = d.card_pk ORDER BY d.date DESC LIMIT 20;"
```

### 全部やり直す（DBを消す）

```bash
docker compose down -v
```

---

## 9. スクレイピングの方針（重要）

- **メルカリの自動取得は実装していません。** 検索結果HTMLに価格データが存在せず（空スケルトンのみ）、
  データを持つ `/v1/` `/v2/` の内部APIは robots.txt で明示的に Disallow されているためです。
  代替案は docs/00_design.md の 5.2 を参照してください。
- **駿河屋** は robots.txt で `Crawl-delay: 30` が指定されています。Phase 3 の実装ではこれを厳守します。
- **KONAMI公式** には robots.txt がありません（404）。それでも並列度1・3秒間隔・1日1回でアクセスします。
- User-Agent は偽装せず、連絡先を含めて名乗ります（`.env` の `CRAWLER_USER_AGENT`）。
- カード画像の著作権は権利者にあります。一般公開する際は自前配信をやめ、
  公式URLへのリンクまたは出典明記に切り替えられるよう、DBには公式URLとローカルパスを別々に持たせています。
