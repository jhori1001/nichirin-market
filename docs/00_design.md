# 日輪バトルスラッシュ カード相場サイト 設計書

最終更新: 2026-08-21

---

## 0. 事前調査で確認した「事実」

推測ではなく実際にHTTPリクエストして確認した結果です。設計判断の根拠になります。

| # | 対象 | 確認結果 |
|---|------|----------|
| F-1 | `p.eagate.573.jp/game/kimetsu/bslash/card/index.html` | HTTP 200 / 43,511 bytes。`robots.txt` は **404（存在しない）**。 |
| F-2 | 掲載枚数 | `card_type=battle` で **45枚**、`card_type=support` で **15枚**。**合計60枚（1弾のみ）**。ページャ（`li[data-page]`）は現状出現しない。 |
| F-3 | 絞り込みの実装 | JSがフォームを動的生成し `POST` する **サーバサイド絞り込み**。パラメータは `page` / `part`(収録弾) / `card_type` / `battle` / `rare` / `keyword` / `cardname_only`。 |
| F-4 | **HTML内の文字情報** | **カードID・カード名・レアリティ・バトルタイプがHTMLに一切存在しない。** 取得できるのは `<div class="cardset battle" id="wxd814">` という要素IDと、画像URLの `?c=<32桁hash>` のみ。文字はすべてカード画像に焼き込まれている。 |
| F-5 | カード画像 | `Content-Type: image/webp`、約364KB、`Last-Modified` ヘッダあり（差分検知に利用可）。表 `item/card/img.html?c=`、裏 `item/card/img_back.html?c=`。 |
| F-6 | WAF | `_Incapsula_Resource` を検出。Imperva配下。低頻度・逐次アクセスなら問題ないが、並列大量アクセスは遮断されうる。 |
| F-7 | メルカリ `robots.txt` | `Disallow: /mypage/ /purchase/ /sell/ /transaction/ /language?* /v1/ /v2/`。**内部APIである `/v1/` `/v2/` が明示的に禁止**。`/search` 自体は非禁止。 |
| F-8 | メルカリ検索HTML | `?status=sold_out` 付きで取得しても、含まれるのは `data-testid="item-cell-skeleton"` × 15 の**空スケルトンのみ**。商品ID・価格・タイトルは1件も含まれない。データはクライアントJSが `/v1/ /v2/` を叩いて描画している。 |
| F-9 | 駿河屋 `robots.txt` | 既定グループに **`Crawl-delay: 30`**。`Disallow: /search/`、`/mypage/`、`/cargo/` ほか。`ClaudeBot` / `GPTBot` / `Amazonbot` 等のAIクローラは全面Disallow。`Content-Signal: search=yes, ai-train=no, use=reference`。商品ページ (`/product/`) 自体はDisallowされていない（`/product/edit/` のみ禁止）。sitemapを200本以上公開している。 |
| F-10 | カードID体系 | `A01-001` 形式。パラレルは **別カードID** が振られ、レアリティ表記は `UR＊`（例: A01-002 竈門炭治郎 UR＊【パラレル】）。レアリティは UR / SR / R / C（サポートは SR / R / C）。 |
| F-11 | カード面のレイアウト | **カード番号とカード名は「裏面」に印字されている**（実物で確認済み）。表面にあるのはレアリティ（右下）とステータスのみで、カード番号は存在しない。裏面はバトル=縦600x870（番号は右上・名前は上部中央）、サポート=横870x600（番号とレアリティは右下・名前は右端に縦書き）。**パラレル版は表面右下が `UR＊`**（通常版は `UR`）。 |

| F-12 | Yahoo!フリマ `robots.txt` | `Disallow: /search/*?*sold=` ほか `sort=` `order=` `specs=` `conditions=` `open=` `minPrice=` `maxPrice=` `showFilter=` の**パラメータ付きURLのみ**禁止。`/search/<キーワード>` と `/item/<id>` そのものは**禁止されていない**。 |
| F-13 | Yahoo!フリマ 検索HTML | **サーバ側で描画済み**。`__NEXT_DATA__` に1ページ100件ぶんの商品ID・タイトル・価格・商品状態・カテゴリ・出品日・出品者評価が構造化JSONで入っている（メルカリと対照的）。 |
| F-14 | Yahoo!フリマ 商品ページ | `/item/<id>` も SSR。`status`（OPEN 等）と `isPurchased` を持つ。売却済みの判定に使える。 |
| F-15 | 検索の挙動 | キーワードにカードIDを入れると効く（`A01-001 竈門炭治郎 日輪バトルスラッシュ` で34件）。カード単位の検索で1日60リクエスト程度に収まる。 |
---

## 1. 要件の理解

現在60枚（今後の弾追加で増加）のカードそれぞれについて、

1. KONAMI公式のカードマスタを毎日確認し、新規カードを自動検出する
2. フリマ成約価格（売却済み）を有効20〜30件集め、**中央値**を「現在相場」とする
3. 駿河屋の買取価格を取得する
4. 日次スナップショットを永続化し、前日比と価格推移グラフを提供する
5. 毎日 02:00 (Asia/Tokyo) に全自動実行し、失敗原因が追えるログを残す

初期は個人利用。将来的に会員登録・お気に入り・所有カード資産額・価格通知（LINE/メール）を追加できる構造にする。

---

## 2. 技術的に難しい部分・リスク

### R-1【最重要 / 前提の変更が必要】メルカリの自動取得は技術的にもToS的にも成立しない

- F-8 のとおり、検索結果HTMLに価格データは**存在しない**。したがって `requests` + `BeautifulSoup` 方式は0件で終わる。
- データが存在するのは `/v1/` `/v2/` の内部APIだが、F-7 のとおり **robots.txt で明示的に Disallow** されている。加えてDPoP署名付きトークンを要求する。
- Playwright でヘッドレス描画すれば画面には出るが、それは内部でその禁止対象APIを叩いているだけであり、robots.txt の意思表示を迂回する行為に等しい。メルカリ利用規約も自動的な情報収集・複製を禁じている。
- **要件26の指示に従い、迂回方法は提案しない。** 代わりに「価格ソース差し替え可能アーキテクチャ」を採用する（5.2・10.0 参照）。

  影響範囲は限定的である。相場計算・外れ値除去・信頼度判定・日次保存・前日比・グラフ・ランキング・通知はすべて**価格ソースに依存しない**。ソースアダプタを1つ実装すれば全機能が動く。

### R-2【前提の変更が必要】公式サイトからカードID・カード名・レアリティが取得できない

F-4 のとおり。要件2「カードIDをシステム上の基本識別子として扱う」をそのまま実装できない。

**採用する解決策（ハイブリッドキー方式）**

| キー | 役割 | 取得元 |
|------|------|--------|
| `cards.id` (BIGSERIAL) | 内部サロゲートキー。全FKはこれを参照 | DB |
| `cards.konami_image_key` (CHAR(32), NOT NULL, UNIQUE) | **公式との突合に使う自然キー**。画像URLの `c=` 値。公式が発番しており安定・一意 | KONAMI |
| `cards.card_id` (VARCHAR(32), UNIQUE, NULL可) | 業務キー `A01-001`。人間・メルカリ・駿河屋との突合に使う | CSV手入力 or OCR |

- 新規カードの**検出**は `konami_image_key` で完全自動化される（新しいハッシュ＝新カード）。
- レアリティ・バトルタイプ・収録弾は、絞り込みPOSTの集合演算で**自動復元できる**（実測で枚数が一致）。
- `card_id` とカード名は**裏面画像から読み取って `backend/data/card_master_seed.csv` に整備済み（60/60）**。
  検証は「A01-001〜A01-060 が重複なく揃うこと」と「カード面のレアリティが絞り込み由来の値と全件一致すること」の2点で行った。
  新弾が出たら差分の数枚を同じ方法で追記する。
- `card_id` が未入力のカードは「マスタ未整備」として管理画面に一覧表示し、価格収集の対象外にする（誤った検索キーで誤ったデータを集めるより、集めない方が正しい）。

### R-3 駿河屋の Crawl-delay: 30

- 60枚 × 30秒 = 30分。1日1回なら許容範囲。ただし枚数が500枚に増えると4時間超になるため、**商品URLを `cards.surugaya_url` にキャッシュして再検索を避ける**設計にする。
- `/search/` が Disallow なので、初回のURL引き当てはカテゴリ一覧ページ／公開sitemap経由で行う。それでも引き当たらないカードは管理画面から手動でURLを登録できるようにする。

### R-4 その他

| リスク | 対策 |
|--------|------|
| Imperva WAF による遮断 | 逐次アクセス（並列度1）、リクエスト間隔3秒以上、連絡先を含む正直な User-Agent、429/503 で exponential backoff、1日1回のみ |
| 通常版とパラレル版の取り違え | パラレルは別 `card_id`（A01-002 = UR＊）。判定では `card_id` 完全一致を最重視（+60点）し、`is_parallel` 不一致は減点ではなく**即除外**扱い |
| 新弾追加でスキーマが壊れる | `series`(収録弾) は文字列カラム。`part` パラメータ値を全走査するバッチにしておく |
| サンプル数不足で相場が信用できない | `confidence` を必ず併記し、5件未満は「参考価格」表示（11.4） |
| 一般公開時の権利 | カード画像は公式の著作物。自サイトでの再配信はリスク。公開時は**公式URLへの直リンク or サムネイル生成 + 出典明記**に切り替えられるよう、`image_front_url`(公式URL) と `image_front_path`(ローカル) を分離して保持する |

---

## 3. 推奨アーキテクチャ

| レイヤ | 採用 | 理由 |
|--------|------|------|
| 収集 | Python 3.12 + httpx + BeautifulSoup4 (+ 将来 Pillow/imagehash/OpenCV) | 画像ハッシュ・OCRのエコシステムが圧倒的。Playwrightは**使わない**（R-1のため不要になった） |
| API | FastAPI + SQLAlchemy 2.0 + Alembic | 相場計算ロジックを収集層と同一言語に置ける。OpenAPI自動生成でフロントの型が楽 |
| DB | PostgreSQL 16 | 時系列集計・JSONB・部分インデックスが必要 |
| フロント | Next.js 15 (App Router) + TypeScript + Recharts | 要件どおり。SSRでSEO対応（将来の一般公開に有利） |
| 定期実行 | APScheduler をワーカーコンテナに常駐（`CronTrigger(hour=2, timezone="Asia/Tokyo")`） | `docker compose up` だけで完結。外部依存なし。クラウド移行時は同じCLIを Cloud Scheduler から叩くだけ |
| 開発環境 | Docker Compose (db / api / worker / web) | 要件23 |

**Next.js API Routes 単独案を採らない理由**：収集層は確実にPythonになる。そこでNode側にAPIを置くと、相場計算ロジックがTypeScriptとPythonに二重実装され、バッチとAPIで数字がズレる事故が起きる。

---

## 4. システム構成図

```
                         +--------------------------+
  ブラウザ ------------> |  web  : Next.js  :3000   |
                         +------------+-------------+
                                      | REST (OpenAPI)
                         +------------v-------------+
                         |  api  : FastAPI  :8000   |
                         +------------+-------------+
                                      | SQLAlchemy
                         +------------v-------------+
                         |  db   : PostgreSQL :5432 |
                         +------------^-------------+
                                      |
                         +------------+-------------+
                         |  worker : APScheduler    |
                         |  毎日 02:00 Asia/Tokyo   |
                         +------------+-------------+
                                      |
        +-----------------------------+------------------------------+
        v                             v                              v
 KonamiCollector              PriceSource (ABC)              SurugayaCollector
 公式カード一覧POST        +- ManualCsvSource   [MVP]        商品ページ 30秒間隔
 画像 Last-Modified差分    +- LicensedApiSource [将来]       買取価格・買取状態
                           +- (メルカリ枠: 未実装 / R-1)
```

---

## 5. データ取得フロー

### 5.1 KONAMI（Phase 1・実装済み）

```
for card_type in [battle, support]:
    for part in [ALL]:                     # 弾追加時はここを走査
        page = 0
        while True:
            POST /game/kimetsu/bslash/card/index.html
                 data = {card_type, part?, page}
            parse div.cardset[id]           # -> konami_element_id
                  li.front img[src]         # -> 表画像URL -> c= を image_key として抽出
                  li:last-child img[src]    # -> 裏画像URL
            if li[data-page] が無い: break
            page += 1
    3秒 sleep（リクエスト間）

upsert cards (konami_image_key をキー)
  新規 -> first_seen_at = now, is_active = true
  既存 -> last_seen_at = now
今回のクロールで出現しなかった既存カード -> is_active = false（掲載終了検知。削除はしない）

画像: HEAD で Last-Modified を確認 -> 変化時のみ GET -> storage/cards/<image_key>_front.webp
```

### 5.2 フリマ成約価格（Phase 2・実装済み）— メルカリではなく Yahoo!フリマ

**採用: Yahoo!フリマの出品追跡方式。** R-1 のとおりメルカリは規約内で取得する手段が無いため、
実測で取得可能と確認できた Yahoo!フリマ に切り替えた（F-12〜F-15）。

Yahoo!フリマも「売却済みだけの絞り込み検索」は禁止されているので、**禁止パスを踏まずに**
成約価格を得るために次の追跡方式をとる。

```
毎日
 ├ 1. カードごとに /search/<キーワード> を叩き、販売中(open)の出品を記録   … 許可パス
 │      キーワード: 「A01-001 竈門炭治郎 日輪バトルスラッシュ」（パラレルは末尾に「パラレル」）
 ├ 2. 前回見えていたのに今回消えた出品を DB から洗い出す                   … 通信なし
 ├ 3. その出品の /item/<id> を確認する                                     … 許可パス
 └ 4. status/isPurchased が売却済みなら sold として成約価格を確定

禁止パラメータは ALLOWED_SEARCH_PARAMS で送信前に機械的に弾く（テストで固定）
```

| 項目 | 内容 |
|---|---|
| 実測の負荷 | 60枚で38リクエスト・約4分（間隔3秒）。個別確認は1日数十件 |
| 制約 | **運用開始日より前の履歴は取れない**。実用的な相場まで1〜2週間、信頼度「高」まで約1ヶ月 |
| 暫定の代替指標 | 販売中の最安値（`daily_prices.lowest_asking_price`）を画面に併記 |
| 1商品が複数カードに該当した場合 | `sale_listings` は (source, external_id) が一意。**判定スコアが高いカードが勝つ** |

**補助手段**として、手入力CSV（`ManualCsvSource` / `source='manual'`）も引き続き使える。
**将来の選択肢**として、メルカリと正式にデータ連携しているオークファンの有償API/MCPがある
（一般公開まで見据えるならこれが正攻法）。いずれも `PriceSource` 相当の差し替えで済む。
### 5.3 駿河屋（Phase 3）

```
if cards.surugaya_url が空:
      公開sitemap / カテゴリ一覧から card_id・カード名でURLを引き当て -> 保存
      引き当て失敗 -> buyback_status = 'not_listed' として記録、管理画面で手動登録可能に
GET cards.surugaya_url                    # 30秒間隔を厳守（robots.txt Crawl-delay）
parse 買取価格 / 買取状態
  金額あり            -> status = 'published'
  「要見積」          -> status = 'quote_required'
  「買取停止」        -> status = 'suspended'
  ページなし          -> status = 'not_listed'
upsert buyback_prices (card_pk, shop, date)
```

---

## 6. DBテーブル設計

### 設計方針
- 全FKは `cards.id`（BIGSERIAL）を参照。`card_id` は後から変わりうるので参照キーにしない。
- **要件20の `mercari_sales` は `sale_listings`（`source` 列付き）に一般化した。** 理由：R-1により価格ソースが複数になることが確定しており、ソースごとにテーブルを増やすと相場計算SQLがソース数だけ分岐するため。`source='mercari'` で絞れば元の要件と等価。
- 閾値類はハードコードせず `app_settings` にJSONで保持（要件9・10）。

### 6.1 `cards` — カードマスタ

| カラム | 型 | 制約 | 備考 |
|--------|----|------|------|
| id | BIGSERIAL | PK | |
| konami_image_key | CHAR(32) | NOT NULL, UNIQUE | 公式画像の `c=` 値。**公式との突合キー** |
| konami_element_id | VARCHAR(32) | | `wxd814` |
| card_id | VARCHAR(32) | UNIQUE, NULL可 | `A01-001` |
| name | VARCHAR(128) | NULL可 | |
| rarity | VARCHAR(16) | NULL可 | UR / SR / R / C |
| is_parallel | BOOLEAN | NOT NULL DEFAULT false | `UR＊` |
| card_type | VARCHAR(16) | NOT NULL | battle / support |
| battle_type | VARCHAR(8) | NULL可 | 力 / 技 / 心 |
| series | VARCHAR(32) | NULL可 | 収録弾 |
| image_front_url / image_back_url | TEXT | | 公式URL |
| image_front_path / image_back_path | TEXT | | ローカル保存先 |
| image_front_last_modified | TIMESTAMPTZ | | 差分DL判定 |
| image_phash | BIGINT | NULL可 | 将来の画像照合用 |
| official_url | TEXT | | |
| surugaya_url | TEXT | NULL可 | 引き当て結果キャッシュ |
| search_keywords | TEXT | NULL可 | 検索文字列の上書き |
| is_active | BOOLEAN | NOT NULL DEFAULT true | 公式掲載中か |
| first_seen_at / last_seen_at | TIMESTAMPTZ | NOT NULL | 要件2 |
| created_at / updated_at | TIMESTAMPTZ | NOT NULL | |

INDEX: `card_id`, `rarity`, `series`, `card_type`, `is_active`

### 6.2 `sale_listings` — 成約商品（要件20の `mercari_sales` を一般化）

| カラム | 型 | 備考 |
|--------|----|------|
| id | BIGSERIAL PK | |
| source | VARCHAR(16) NOT NULL | mercari / manual / yahoo_auction / ... |
| external_id | VARCHAR(64) NOT NULL | 商品ID |
| card_pk | BIGINT FK->cards.id NULL可 | 判定できなかった商品も証跡として残す |
| url / title | TEXT | |
| description_excerpt | TEXT | |
| price | INTEGER NOT NULL | |
| sold_at | TIMESTAMPTZ NULL可 | |
| image_url TEXT / image_phash BIGINT | | |
| item_condition | VARCHAR(32) | |
| match_score | INTEGER | 10章のスコア |
| is_adopted | BOOLEAN NOT NULL | |
| exclusion_reason | VARCHAR(64) NULL可 | set / bulk / complete / deck / other_card / parallel_mismatch / rarity_mismatch / low_score |
| collected_at | TIMESTAMPTZ NOT NULL | |
| raw | JSONB | 判定内訳の保存（デバッグ用） |

**UNIQUE (source, external_id)** = 要件21の重複排除。
INDEX: `(card_pk, is_adopted, sold_at DESC)`

### 6.3 `daily_prices` — 日次相場（要件13）

`id / card_pk FK / date DATE / source VARCHAR(16) / average_price INT / median_price INT / min_price INT / max_price INT / sample_count INT / excluded_count INT / confidence VARCHAR(16) / surugaya_buy_price INT NULL / updated_at`

**UNIQUE (card_pk, date, source)**。グラフは1カード1日1行の読み取りで済む。
`surugaya_buy_price` はグラフ描画高速化のための意図的な非正規化（正は buyback_prices）。

### 6.4 `buyback_prices` — 買取価格履歴（要件11）

`id / card_pk FK / shop VARCHAR(32) / date DATE / price INT NULL / status VARCHAR(24) / url TEXT / product_code VARCHAR(64) / fetched_at TIMESTAMPTZ`

status: `published` / `quote_required` / `suspended` / `not_listed`
**UNIQUE (card_pk, shop, date)**

### 6.5 `batches` — バッチ実行単位

`id UUID PK / name / status(running|success|partial|failed) / started_at / finished_at / stats JSONB / error TEXT`

### 6.6 `crawl_logs` — 個別処理ログ（要件19）

`id BIGSERIAL / batch_id FK / job_name / card_pk FK NULL / target_url / status(success|skipped|failed) / http_status INT / message TEXT / fetched_count / adopted_count / excluded_count / started_at / finished_at / duration_ms`

### 6.7 `app_settings` — 設定値（要件9・10）

`key VARCHAR(64) PK / value JSONB / description TEXT / updated_at`

初期シード：

```json
{
  "pricing.iqr_multiplier": 1.5,
  "pricing.median_lower_ratio": 0.5,
  "pricing.median_upper_ratio": 2.0,
  "pricing.target_samples": 30,
  "pricing.min_samples": 20,
  "pricing.max_scan_items": 120,
  "matching.score_threshold": 70,
  "matching.image_enabled": false,
  "matching.weights": {"card_id": 60, "name": 20, "rarity": 10, "image": 20,
                       "set": -50, "bulk": -50, "complete": -50, "other_card_id": -100},
  "confidence.levels": [{"min": 20, "label": "高"}, {"min": 10, "label": "中"},
                        {"min": 5, "label": "低"}, {"min": 1, "label": "参考価格"},
                        {"min": 0, "label": "相場データなし"}],
  "crawl.konami.interval_sec": 3.0,
  "crawl.surugaya.interval_sec": 30.0,
  "crawl.max_retries": 3,
  "crawl.timeout_sec": 20
}
```

### 6.8 将来テーブル（Phase 6以降 / MVPでは作らない）

`users` / `favorites` / `user_cards`(所有カード・取得単価) / `alert_rules`(card_pk, type, operator, threshold, channel) / `notifications`。
いずれも `cards.id` を参照するだけで追加でき、既存テーブルの変更は不要。

---

## 7. ディレクトリ構成

```
nichirin-market/
├── docker-compose.yml
├── .env.example
├── README.md
├── docs/
│   └── 00_design.md              <- 本書
├── storage/                      <- カード画像（ボリュームマウント）
├── backend/
│   ├── Dockerfile
│   ├── requirements.txt
│   ├── alembic.ini
│   ├── alembic/
│   │   ├── env.py
│   │   ├── script.py.mako
│   │   └── versions/0001_initial.py
│   ├── data/
│   │   └── card_master_seed.csv  <- 手入力するカードマスタ
│   └── app/
│       ├── config.py             <- 環境変数
│       ├── db.py                 <- Engine / Session
│       ├── models.py             <- 全テーブル定義
│       ├── schemas.py            <- Pydantic
│       ├── main.py               <- FastAPI エントリ
│       ├── api/
│       │   ├── cards.py
│       │   └── admin.py
│       ├── collectors/
│       │   ├── http.py           <- 共通HTTPクライアント（間隔/リトライ/backoff）
│       │   └── konami.py         <- Phase 1
│       ├── services/
│       │   ├── settings.py       <- app_settings 読み書き
│       │   └── card_master.py    <- CSV import / export
│       └── jobs/
│           ├── runner.py         <- batches/crawl_logs を張るラッパ
│           └── crawl_konami.py   <- CLI
└── frontend/                     <- Phase 4
```

---

## 8. API設計

| Method | Path | 用途 |
|--------|------|------|
| GET | `/api/cards` | 一覧。`q` `series` `rarity` `card_type` `is_parallel` `sort`(price_desc/price_asc/change_desc/change_asc/buyback_desc/card_id) `page` `per_page` |
| GET | `/api/cards/{card_id}` | 詳細（相場・前日比・買取・信頼度） |
| GET | `/api/cards/{card_id}/prices?range=7d\|30d\|90d\|all` | グラフ用時系列 |
| GET | `/api/cards/{card_id}/sales?limit=30` | 採用/除外された成約明細 |
| GET | `/api/rankings/{type}` | price / gainers_24h / losers_24h / buyback（将来 gainers_7d 等） |
| GET | `/api/dashboard` | トップページ集計 |
| GET | `/api/admin/batches` | バッチ履歴 |
| GET | `/api/admin/logs?batch_id=` | 取得エラー詳細 |
| POST | `/api/admin/recrawl` | `{"card_ids":[...], "targets":["konami","price","surugaya"]}` 個別再取得（要件19） |
| POST | `/api/admin/import/sales` | 成約価格CSVインポート（5.2 案A） |
| GET/POST | `/api/admin/settings` | 閾値の参照・変更 |
| GET | `/api/admin/master/incomplete` | `card_id` 未入力カード一覧 |

将来の会員機能は `/api/me/*` に切る（既存パスに影響なし）。

---

## 9. バッチ設計

**エントリ**：`worker` コンテナの APScheduler が毎日 02:00 Asia/Tokyo に `daily_batch` を起動。手動実行は `docker compose exec api python -m app.jobs.crawl_konami` など。

```
daily_batch
 |- 1. batches 行を作成 (status=running)
 |- 2. crawl_konami        ... 新規カード検出 / 画像差分DL / is_active更新
 |- 3. collect price       ... PriceSource.fetch() -> sale_listings upsert
 |- 4. 商品判定 (10章)     ... match_score 付与、閾値未満は is_adopted=false
 |- 5. 除外 (10.3)         ... セット/まとめ/コンプ等
 |- 6. 外れ値除去 (11.2)   ... IQR + 中央値レシオガード
 |- 7. 相場計算 (11.1)     ... avg/median/min/max/sample/excluded/confidence
 |- 8. crawl_surugaya      ... 30秒間隔厳守
 |- 9. daily_prices upsert (card_pk, date, source)
 |-10. 前日比計算 (11.3)
 +-11. batches を success / partial / failed で確定、stats を JSONB 保存
```

**冪等性**：全ステップが upsert。同日に2回流しても行は増えない。
**部分失敗**：カード単位で try/except し、失敗は `crawl_logs` に記録して次のカードへ進む。1枚の失敗で全体を落とさない。バッチ全体は `partial` になる。
**リトライ**：HTTP 429/500/502/503/504 と接続エラーのみ、最大3回、`1s -> 2s -> 4s`（±20%ジッタ）。404は即失敗扱い（リトライしない）。
**User-Agent**：`NichirinMarketBot/0.1 (+personal price tracker; contact: YOUR_EMAIL)` を環境変数で設定。偽装しない。
**タイムアウト**：接続5秒 / 読み取り20秒。

---

## 10. 商品判定アルゴリズム

### 10.0 ソース抽象（R-1対応の中核）

```python
class PriceSource(ABC):
    source_code: str
    @abstractmethod
    def fetch_sold_items(self, card: Card, limit: int) -> list[RawItem]: ...
```

`ManualCsvSource`（MVP）／`LicensedApiSource`（将来）がこれを実装する。判定以降の処理はすべて `RawItem` に対して動くため、ソースが変わっても再実装は不要。

### 10.1 スコアリング（重みは `app_settings` から可変）

| 条件 | 点 |
|------|----|
| タイトル or 説明に `card_id` が完全一致（`A01-001` / `A01001` / `A01 001` を正規化して比較） | **+60** |
| カード名が一致（NFKC正規化・全半角統一・記号除去後） | +20 |
| レアリティ表記が一致 | +10 |
| 画像pHashのハミング距離 <= 8（Phase 7以降） | +20 |
| `セット` / `set` を含む | -50 |
| `まとめ` / `まとめ売り` / `枚セット` / `一括` | -50 |
| `コンプ` / `コンプリート` / `フルコンプ` | -50 |
| **別カードIDを含む**（自カード以外の `A\d{2}-\d{3}` が出現） | **-100** |
| `デッキ` / `おまけ` / `付属` | -30 |
| パラレル表記の不一致（自カードが通常なのに `パラレル`/`UR＊` を含む、またはその逆） | **即除外**（減点ではない） |

### 10.2 採用しきい値：**70点**

根拠：`card_id` 完全一致（60）だけでは通らず、`+レアリティ一致`（70）または `+カード名一致`（80）で通る。一方 `card_id` 無しでカード名+レアリティのみ（30）は通らない。カードIDは商品タイトルに書かれる慣習が強いため、「IDが取れていない商品は採用しない」＝ **precision優先** の設定。サンプルが集まらない場合はしきい値を60に下げる運用を管理画面から行う（`app_settings`）。

### 10.3 除外の二段構え

単純キーワード除外の誤判定（例：「セット販売ではありません」「まとめ買い歓迎」）を避けるため：

1. **否定文脈の除去**：`セット` の直後に `ではありません` / `不可` が続く場合は減点しない。
2. **枚数トークン検査**：`\d+枚` が出現し、その数値が2以上なら -50。「1枚」なら減点なし。
3. **複数カードID検出**：本文中の `A\d{2}-\d{3}` パターンをすべて抽出し、自カード以外が1件でもあれば -100。これが最も誤判定に強い。

### 10.4 画像判定（Phase 7・任意）

**推奨：pHash（`imagehash` ライブラリ）**。CLIPは精度は高いがモデル配布・GPU・推論時間のコストが重く、60枚規模には過剰。カード画像は構図・枠が固定なので、pHash 64bit のハミング距離で十分に分離できる。
実装：公式表画像の pHash を `cards.image_phash` に事前計算 -> 商品1枚目画像の pHash と比較 -> 距離 <= 8 で +20点。**MVPでは無効化しておき、後からフラグで有効化できる**構成にする（`app_settings["matching.image_enabled"]`）。

### 10.5 実装とテスト

判定ロジックは `app/services/matching.py`、正規化は `app/services/normalize.py` にある。
どちらもDB・ネットワークに依存しない純粋関数なので、期待挙動は pytest で固定してある。

```bash
docker compose exec api pytest
```

| テストファイル | 固定している挙動 |
|---|---|
| `tests/test_normalize.py` | カードIDの表記ゆれ吸収、レアリティ誤検出の抑制、枚数抽出、パラレル表記 |
| `tests/test_matching.py` | しきい値70の境界、別カードID優先、否定文脈、パラレル/レアリティ即除外 |
| `tests/test_pricing.py` | IQR除去、中央値レシオガード、少数サンプルのスキップ、前日比 |
| `tests/test_price_source.py` | CSVパース、価格・日付の表記ゆれ、external_id の安定性 |
| `tests/test_pipeline.py` | CSV→判定→除外→相場計算の通し |

---

## 11. 相場計算アルゴリズム

### 11.1 手順

```
1. 対象カードの sale_listings のうち is_adopted=true を sold_at 降順で取得
2. 目標30件（target_samples）に達するまで遡る。検索結果30件ではなく「有効30件」が目標。
   走査上限 max_scan_items=120 件で打ち切り（無限に遡らない）
3. 外れ値除去（11.2）
4. 集計:
     median_price   <- 中央値  ★これが「現在相場」
     average_price  <- 平均     （補助表示）
     min_price / max_price
     sample_count   <- 外れ値除去後の採用件数
     excluded_count <- 判定除外 + 外れ値除去の合計
5. confidence 判定（11.4）
6. daily_prices に upsert
```

### 11.2 外れ値除去（設定値で調整可能）

```
Q1, Q3 = 第1/第3四分位（線形補間）
IQR    = Q3 - Q1
lower  = Q1 - iqr_multiplier * IQR      # 既定 1.5
upper  = Q3 + iqr_multiplier * IQR
さらに:
lower  = max(lower, median * median_lower_ratio)   # 既定 0.5
upper  = min(upper, median * median_upper_ratio)   # 既定 2.0
-> [lower, upper] の外は集計から除外し、daily_prices.excluded_count に加算する
```

※ サンプルが4件未満のときはIQRが不安定なので**外れ値除去をスキップ**する（除去しすぎて0件になる事故を防ぐ）。
※ 外れ値かどうかは「その日にどの30件を見たか」で変わる日付依存の判断なので、
`sale_listings.exclusion_reason` には書き戻さない。同カラムは商品判定（10章）の結果だけを表す。
※ 万一すべてが範囲外になった場合は、除去しなかったものとして扱う（安全弁）。

### 11.3 前日比（要件14）

```
prev = daily_prices(card, date - 1day)
prev が無い or prev.median_price が NULL -> 「比較データなし」
diff  = today.median - prev.median
ratio = diff / prev.median * 100        # 小数第1位まで
```
前日データが欠損している場合、直近7日以内の最新値にフォールバックし「(N日前比)」と明示する運用も可能（`app_settings` で切替）。

### 11.4 信頼度（要件10・設定値で変更可）

| sample_count | ラベル |
|---|---|
| 20-30 | 高 |
| 10-19 | 中 |
| 5-9 | 低 |
| 1-4 | 参考価格 |
| 0 | 相場データなし |

---

## 12. MVP開発手順

要件27の順序を基本としつつ、**Phase 1.5（マスタ整備）を追加**します。R-2により、これを挟まないとPhase 2で正しい検索キーを組み立てられないためです。

| Phase | 内容 | 完了条件 |
|-------|------|----------|
| **1** | docker compose / DBスキーマ全テーブル / KONAMI収集 / 画像DL / CLI | `cards` に60行入り、`storage/cards/` に120枚のwebpが落ちる |
| **1.5** | `card_master_seed.csv` にID・名前・レアリティ・パラレル区分を記入 -> import | マスタ整備率 60/60 |
| **2** | `PriceSource` 抽象 + `ManualCsvSource` / 判定 / 外れ値 / 相場計算 / daily_prices | CSVを投入すると中央値・信頼度・前日比が出る |
| **3** | 駿河屋収集（30秒間隔・URLキャッシュ・買取状態） | `buyback_prices` に日次で入る |
| **4** | Next.js：一覧 / 詳細 / Rechartsグラフ（7/30/90/全） | ブラウザで相場推移が見える |
| **5** | APScheduler 02:00 JST / batches・crawl_logs 完備 | 翌朝データが自動更新されている |
| **6** | 管理画面 / ランキング / ダッシュボード / 個別再取得 | 失敗原因が画面で追える |
| **7（将来）** | pHash画像判定 / 会員・お気に入り・所有カード / 通知 | — |

**Phase 1 と 1.5 を先に完了させることを強く推奨します。** マスタが60行しかない今のうちに整備しておけば、以降の弾追加は差分数枚で済みます。
