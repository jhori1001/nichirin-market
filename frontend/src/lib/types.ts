// backend/app/schemas.py と1対1で対応させる。
// APIを変えたらここも変える。

export type ConditionGrade = "all" | "mint" | "damaged";

/** 相場の出どころ。asking=販売中の平均 / sold=売れた価格の平均 */
export type PriceBasis = "asking" | "sold";

export type ConditionPrice = {
  grade: ConditionGrade;
  label: string;
  median_price: number | null;
  average_price: number | null;
  /** 販売中の出品の平均（外れ値を除いたもの） */
  average_asking_price: number | null;
  /** 画面に出す相場。販売中の平均、出せなければ売れた価格の平均 */
  display_price: number | null;
  /** display_price が何の数字か。見出しのラベルと増減の計算を合わせるのに使う */
  display_basis: PriceBasis | null;
  /** その相場を出した日。今日でなければ画面に「◯/◯時点」と添える */
  display_date: string | null;
  lowest_asking_price: number | null;
  sample_count: number;
  asking_count: number;
  // 何日ぶんの成約から出した相場か（30 / 90）。出せなかった日は null
  window_days: number | null;
  confidence: string | null;
  diff_amount: number | null;
  diff_ratio: number | null;
  diff_label: string;
  // 7日間・30日間の変動。backend/app/schemas.py には無い、詳細ページの
  // 見出し表示のために画面側だけで計算しているフィールド（lib/queries.ts）。
  change_7d_amount: number | null;
  change_7d_ratio: number | null;
  change_30d_amount: number | null;
  change_30d_ratio: number | null;
  /** 60日・90日の変動（一覧の値上がり・値下がり順の期間タブ用。2026-11-16） */
  change_60d_amount: number | null;
  change_60d_ratio: number | null;
  change_90d_amount: number | null;
  change_90d_ratio: number | null;
};

/** カードショップの販売価格。フリマの相場が無いカードに「ショップ参考価格」として出す */
export type ShopPrice = {
  price: number;
  /** 表示用の店名 */
  shop: string;
  /** 店のロゴ画像（public 以下のパス）。無ければ null */
  logo: string | null;
  /** 店の商品ページ */
  url: string | null;
  stock: number | null;
  /** 取得した日 */
  date: string;
};

export type CardSummary = {
  id: number;
  konami_image_key: string;
  card_id: string | null;
  name: string | null;
  rarity: string | null;
  is_parallel: boolean;
  card_type: string;
  battle_type: string | null;
  series: string | null;
  image_front_url: string | null;
  image_front_path: string | null;
  /** 裏面。効果テキストはこちらに刷られている */
  image_back_url: string | null;
  official_url: string | null;
  is_active: boolean;
  is_master_complete: boolean;
  first_seen_at: string;
  last_seen_at: string;

  median_price: number | null;
  average_price: number | null;
  /** 販売中の出品の平均（「すべて」の状態） */
  average_asking_price: number | null;
  /** 画面に出す相場（「すべて」の状態）。販売中の平均、出せなければ売れた価格の平均 */
  display_price: number | null;
  display_basis: PriceBasis | null;
  display_date: string | null;
  sample_count: number | null;
  confidence: string | null;
  surugaya_buy_price: number | null;
  lowest_asking_price: number | null;
  asking_count: number | null;
  price_date: string | null;
  diff_amount: number | null;
  diff_ratio: number | null;
  diff_label: string;

  conditions: ConditionPrice[];

  /** ショップ参考価格。display_price が無いとき、またはフリマの今日の実績が無く
   *  古い実績（display_date が入る）しか無いときに、画面に出す */
  shop_price: ShopPrice | null;
};

export type CardListResponse = {
  total: number;
  page: number;
  per_page: number;
  items: CardSummary[];
};

export type PricePoint = {
  date: string;
  median_price: number | null;
  average_price: number | null;
  min_price: number | null;
  max_price: number | null;
  sample_count: number;
  excluded_count: number;
  window_days: number | null;
  confidence: string | null;
  lowest_asking_price: number | null;
  asking_count: number;
  /** 販売中の出品の平均（外れ値を除いたもの）。グラフの主役 */
  average_asking_price: number | null;
  condition_grade: string;
  surugaya_buy_price: number | null;
};

/** ショップ参考価格の日ごとの推移（shop_prices。在庫があった日だけ行がある） */
export type ShopPricePoint = {
  date: string;
  price: number;
  stock: number | null;
};

export type ShopPriceHistoryResponse = {
  card_id: string | null;
  konami_image_key: string;
  /** shop_prices.shop の値（例: "fullahead"） */
  shop: string;
  /** 表示用の店名（例: "フルアヘッド"） */
  shop_label: string;
  points: ShopPricePoint[];
};

export type PriceHistoryResponse = {
  card_id: string | null;
  konami_image_key: string;
  source: string;
  condition_grade: string;
  range: string;
  points: PricePoint[];
};

export type SaleListingOut = {
  id: number;
  source: string;
  external_id: string;
  url: string | null;
  title: string | null;
  price: number;
  sold_at: string | null;
  item_condition: string | null;
  match_score: number | null;
  is_adopted: boolean;
  exclusion_reason: string | null;
  listing_status: string;
  condition_grade: string;
  item_condition_label: string | null;
  collected_at: string;
};

export type SalesResponse = {
  card_id: string | null;
  adopted_count: number;
  excluded_count: number;
  breakdown: Record<string, number>;
  items: SaleListingOut[];
};

export type BatchOut = {
  id: string;
  name: string;
  status: string;
  started_at: string;
  finished_at: string | null;
  stats: Record<string, unknown> | null;
  error: string | null;
};

export type CrawlLogOut = {
  id: number;
  batch_id: string | null;
  job_name: string;
  card_pk: number | null;
  target_url: string | null;
  status: string;
  http_status: number | null;
  message: string | null;
  fetched_count: number;
  adopted_count: number;
  excluded_count: number;
  started_at: string;
  duration_ms: number | null;
};

export type MasterStatus = {
  complete: number;
  total: number;
  incomplete_cards: CardSummary[];
};
