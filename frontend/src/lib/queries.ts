// backend/app/api/cards.py と admin.py の問い合わせを移植したもの。
//
// Vercel は Python を動かせないため、画面から直接DBを読む。
// 返す形は types.ts（= backend/app/schemas.py）と同じに保つこと。
// 判定・相場計算そのものは今までどおり Python 側（GitHub Actions）が担当し、
// ここは出来上がった結果を読むだけ。

import { query } from "@/lib/db";
import { effectivePrice } from "@/lib/effectivePrice";
import type {
  BatchOut,
  CardListResponse,
  CardSummary,
  ConditionGrade,
  ConditionPrice,
  PriceBasis,
  CrawlLogOut,
  MasterStatus,
  PriceHistoryResponse,
  PricePoint,
  ShopPrice,
  ShopPriceHistoryResponse,
  ShopPricePoint,
  SaleListingOut,
  SalesResponse,
} from "@/lib/types";

// ---------------------------------------------------------------- 定数

const GRADE_ALL = "all";
const GRADE_MINT = "mint";
const PRICED_GRADES: ConditionGrade[] = ["all", "mint", "damaged"];

// 相場計算（daily_pricing.py の MAX_LISTING_AGE_DAYS）と同じ日数。
// 売れ残りの出品は強気な値付けのまま1〜2か月放置されがちで、相場より高い
// まま一覧に残り続ける（ユーザー報告、2026-09-25）。出品日が不明なものは
// 相場計算と同じく除外しない。
const STALE_OPEN_DAYS = 30;

const GRADE_LABEL: Record<string, string> = {
  all: "すべて",
  mint: "美品",
  damaged: "傷あり",
  unknown: "状態不明",
};

// Yahoo!フリマの状態コード → 表示名（services/conditions.py と同じ）
const CONDITION_LABEL: Record<string, string> = {
  new: "新品、未使用",
  used10: "未使用に近い",
  used20: "目立った傷や汚れなし",
  used40: "やや傷や汚れあり",
  used60: "傷や汚れあり",
  used80: "全体的に状態が悪い",
};

export const SORT_KEYS = [
  "card_id",
  "price_desc",
  "price_asc",
  "change_desc",
  "change_asc",
  "buyback_desc",
  "recent",
] as const;
export type SortKey = (typeof SORT_KEYS)[number];

// 相場を計算しないと決まらない並び。取得後に並べ替えてからページを切る
const PRICE_SORTS = new Set<string>([
  "price_desc",
  "price_asc",
  "change_desc",
  "change_asc",
  "buyback_desc",
]);

const RANGE_DAYS: Record<string, number | null> = { "7d": 7, "30d": 30, "90d": 90, all: null };

const CARD_COLUMNS = `
  id, konami_image_key, card_id, name, rarity, is_parallel, card_type, battle_type,
  series, image_front_url, image_front_path, image_back_url, official_url, is_active,
  first_seen_at, last_seen_at
`;

// ---------------------------------------------------------------- 行の型

type CardRow = {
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
  image_back_url: string | null;
  official_url: string | null;
  is_active: boolean;
  first_seen_at: string;
  last_seen_at: string;
};

type PriceRow = {
  card_pk: number;
  date: string;
  source: string;
  condition_grade: string;
  average_price: number | null;
  median_price: number | null;
  min_price: number | null;
  max_price: number | null;
  sample_count: number;
  excluded_count: number;
  window_days: number | null;
  confidence: string | null;
  lowest_asking_price: number | null;
  asking_count: number;
  average_asking_price: number | null;
  surugaya_buy_price: number | null;
};

/** card_pk → 状態 → その日の相場 */
type PriceMap = Map<number, Map<string, PriceRow>>;

// ---------------------------------------------------------------- 相場の取得

/**
 * カードごと・状態ごとの最新 daily_prices。
 *
 * 最新日は「すべて(all)」の行で決め、その日の全状態の行をまとめて取る
 * （状態によって最終更新日がずれないようにするため）。
 */
async function latestPrices(cardIds: number[]): Promise<PriceMap> {
  if (cardIds.length === 0) return new Map();

  const rows = await query<PriceRow>(
    `
    with latest as (
      select card_pk, max(date) as max_date
        from daily_prices
       where card_pk = any($1::int[])
         and condition_grade = $2
       group by card_pk
    )
    select d.*
      from daily_prices d
      join latest l on l.card_pk = d.card_pk and l.max_date = d.date
    `,
    [cardIds, GRADE_ALL],
  );
  return groupByCardAndGrade(rows);
}

/** 相場が出ていない日に、さかのぼって探す日数 */
const RECENT_PRICE_DAYS = 14;

/**
 * 直近で最後に相場が入っていた行（カードごと・状態ごと）。
 *
 * 出品も成約も少ないカードは、今日の行はあっても中身が空になる。
 * それだけで一覧から消えると、サポートカードのように15枚中2枚しか
 * 出てこなくなる。直近2週間で最後に出た相場を、日付を添えて見せる。
 * その日に実際に出した数字なので、作り物にはならない。
 *
 * ただし拾うのは「実際に売れた価格の平均」だけ。販売中の平均は拾わない。
 * 売れていない希望価格は、その日の出品者の強気な値付けで大きくぶれる
 * （珠世 SR は売れる値段が約500円なのに、売れずに取り下げられた高値が
 * 並んだ日の平均 1,600円 が、出品0件のまま古い日付つきで出ていた）。
 * 売れた価格も無ければ、「データ無」にする。
 */
async function recentPrices(cardIds: number[]): Promise<PriceMap> {
  if (cardIds.length === 0) return new Map();

  const rows = await query<PriceRow>(
    `
    select distinct on (card_pk, condition_grade) *
      from daily_prices
     where card_pk = any($1::int[])
       and average_price is not null
       and date >= (timezone('Asia/Tokyo', now())::date - $2::int)
     order by card_pk, condition_grade, date desc
    `,
    [cardIds, RECENT_PRICE_DAYS],
  );
  return groupByCardAndGrade(rows);
}

/**
 * 店名の表示。shop_prices.shop の値から引く。
 *
 * 2026-10-02、公開に向けて実名を伏せた（店から表示してよいと返事を
 * もらっていないため）。中の値（"fullahead"）や集計はそのまま、
 * 画面に出す文字列だけ「某カードショップ」にしている。
 * 実名に戻すときはここを書き換えるだけでよい。
 */
const SHOP_LABEL: Record<string, string> = { fullahead: "某カードショップ" };

/**
 * 店のロゴ（public/shops/ に置く）。
 * 店の商標なので、表示してよいと店から返事をもらうまでは使わない
 * （店名を伏せているのに、ロゴだけ出ると店が特定できてしまうため）。
 * 使うときは SHOP_LOGO にキーを足すだけでよい。
 */
const SHOP_LOGO: Record<string, string> = {};

/**
 * カードショップの販売価格（カードごとの最新の取得日のぶんだけ）。
 *
 * 以前は「店全体の最新の取得日」と完全一致する行だけを見ていたが、
 * 店の一覧ページに載ったり消えたりするカード（在庫切れで一覧自体から
 * 消えるなど）があると、その日だけ行が作られず、他のカードは今日の値段が
 * あるのにこのカードだけ「古い値段があるのに何も出ない」扱いになっていた
 * （2026-10-05、栗花落カナヲで発見。店全体は10/05まで取れているのに、
 * このカードだけ最後の行が10/01で止まっていた）。
 * カードごとに「自分の最新の行」を見るようにし、取得が止まっていても
 * RECENT_PRICE_DAYS（フリマの「直近」と同じ基準）以内ならそのまま出す。
 * 在庫0は stock=0 で行があり、画面側（ShopRef）で「在庫なし」として出す。
 */
async function shopPrices(cardIds: number[]): Promise<Map<number, ShopPrice>> {
  const out = new Map<number, ShopPrice>();
  if (cardIds.length === 0) return out;

  const rows = await query<{
    card_pk: number;
    shop: string;
    price: number;
    stock: number | null;
    url: string | null;
    date: string;
  }>(
    `
    select card_pk, shop, price, stock, url, date::text as date
      from (
        select p.*,
               row_number() over (
                 partition by p.card_pk, p.shop order by p.date desc
               ) as rn
          from shop_prices p
         where p.card_pk = any($1::int[])
           and p.date >= (timezone('Asia/Tokyo', now())::date - $2::int)
      ) ranked
     where rn = 1
     order by price
    `,
    [cardIds, RECENT_PRICE_DAYS],
  );
  // 店が増えたときは、いちばん安い店を出す（order by price の先頭）
  for (const r of rows) {
    if (out.has(r.card_pk)) continue;
    out.set(r.card_pk, {
      price: r.price,
      shop: SHOP_LABEL[r.shop] ?? r.shop,
      logo: SHOP_LOGO[r.shop] ?? null,
      url: r.url,
      stock: r.stock,
      date: r.date,
    });
  }
  return out;
}

/**
 * カードショップの販売価格の日ごとの推移（フルアヘッド専用グラフの下ごしらえ）。
 *
 * shop_prices は1日1回の取得で、在庫があった日だけ行が積み上がる
 * （backend/app/jobs/fetch_shop_prices.py）。フリマの相場（daily_prices）と
 * 違って集計は挟まず、取れた値段をそのまま日付順に返すだけ。
 */
export async function getShopPriceHistory(
  identifier: string,
  options: { days?: number; shop?: string } = {},
): Promise<ShopPriceHistoryResponse | null> {
  const shop = options.shop ?? "fullahead";
  const days = options.days ?? 90;

  const card = await resolveCard(identifier);
  if (!card) return null;

  const rows = await query<{ date: string; price: number; stock: number | null }>(
    `select date::text as date, price, stock
       from shop_prices
      where card_pk = $1 and shop = $2
        and date >= (timezone('Asia/Tokyo', now())::date - ($3::int - 1))
      order by date`,
    [card.id, shop, days],
  );

  return {
    card_id: card.card_id,
    konami_image_key: card.konami_image_key,
    shop,
    shop_label: SHOP_LABEL[shop] ?? shop,
    points: rows,
  };
}

/**
 * カードショップの販売価格の日ごとの推移（複数カードぶんをまとめて）。
 *
 * getMiniHistories のショップ版。ホーム・ランキングのタイルで、フリマの
 * 今日の相場が出せず古い実績しか無いカードのグラフを、ショップ参考価格に
 * 差し替えるために使う（2026-10-05、サポートカードで「09/21時点」のような
 * 古いフリマ1件が見出しに出て安定しないとの指摘）。
 */
export async function getMiniShopHistories(
  cardIds: number[],
  days = 30,
  shop = "fullahead",
): Promise<Record<number, ShopPricePoint[]>> {
  if (cardIds.length === 0) return {};

  const rows = await query<{
    card_pk: number;
    date: string;
    price: number;
    stock: number | null;
  }>(
    `select card_pk, date::text as date, price, stock
       from shop_prices
      where card_pk = any($1::int[])
        and shop = $2
        and date >= (timezone('Asia/Tokyo', now())::date - ($3::int - 1))
      order by card_pk, date`,
    [cardIds, shop, days],
  );

  const out: Record<number, ShopPricePoint[]> = {};
  for (const r of rows) {
    const list = out[r.card_pk] ?? (out[r.card_pk] = []);
    list.push({ date: r.date, price: r.price, stock: r.stock });
  }
  return out;
}

/**
 * `daysBack` 日前に一番近い（それより前の）daily_prices。前日比・7日間比・
 * 30日間比の計算に使う。ちょうどその日にバッチが失敗していても、直前の
 * 成功日まで遡って比較できるよう「以前」で一番新しい行を取る。
 *
 * カードごとに引くとDBへの往復が枚数ぶん発生する（クラウドDBだと1往復が
 * 数十msかかる）ので、1回のクエリでまとめて取る。
 */
async function pricesAtOffset(cardIds: number[], daysBack: number): Promise<PriceMap> {
  if (cardIds.length === 0) return new Map();

  const rows = await query<PriceRow>(
    `
    with latest as (
      select card_pk, max(date) as max_date
        from daily_prices
       where card_pk = any($1::int[])
         and condition_grade = $2
       group by card_pk
    ),
    base as (
      select d.card_pk, d.date, d.source
        from daily_prices d
        join latest l on l.card_pk = d.card_pk and l.max_date = d.date
       where d.condition_grade = $2
    ),
    ranked as (
      select p.*,
             row_number() over (
               partition by p.card_pk, p.condition_grade
               order by p.date desc
             ) as rn
        from daily_prices p
        join base b
          on p.card_pk = b.card_pk
         and p.source = b.source
         and p.date <= b.date - $3::int
    )
    select * from ranked where rn = 1
    `,
    [cardIds, GRADE_ALL, daysBack],
  );
  return groupByCardAndGrade(rows);
}

function groupByCardAndGrade(rows: PriceRow[]): PriceMap {
  const map: PriceMap = new Map();
  for (const row of rows) {
    let byGrade = map.get(row.card_pk);
    if (!byGrade) {
      byGrade = new Map();
      map.set(row.card_pk, byGrade);
    }
    byGrade.set(row.condition_grade, row);
  }
  return map;
}

// ---------------------------------------------------------------- 組み立て

/** 差分の金額・比率だけを計算する。前日比・7日間比・30日間比で共通。 */
function computeDiff(
  todayValue: number | null,
  pastValue: number | null | undefined,
): { amount: number | null; ratio: number | null } {
  if (todayValue === null || !pastValue) return { amount: null, ratio: null };
  const amount = todayValue - pastValue;
  const ratio = Math.round((amount / pastValue) * 1000) / 10;
  return { amount, ratio };
}

function conditionPrice(
  grade: ConditionGrade,
  today: PriceRow | undefined,
  prev: PriceRow | undefined,
  at7: PriceRow | undefined,
  at30: PriceRow | undefined,
  recent: PriceRow | undefined,
  at60?: PriceRow,
  at90?: PriceRow,
): ConditionPrice {
  const item: ConditionPrice = {
    grade,
    label: GRADE_LABEL[grade] ?? grade,
    median_price: today?.median_price ?? null,
    average_price: today?.average_price ?? null,
    average_asking_price: today?.average_asking_price ?? null,
    display_price: null,
    display_basis: null,
    display_date: null,
    lowest_asking_price: today?.lowest_asking_price ?? null,
    sample_count: today?.sample_count ?? 0,
    asking_count: today?.asking_count ?? 0,
    window_days: today?.window_days ?? null,
    confidence: today?.confidence ?? null,
    diff_amount: null,
    diff_ratio: null,
    diff_label: "",
    change_7d_amount: null,
    change_7d_ratio: null,
    change_30d_amount: null,
    change_30d_ratio: null,
    change_60d_amount: null,
    change_60d_ratio: null,
    change_90d_amount: null,
    change_90d_ratio: null,
  };

  // 画面の見出しに出す相場は販売中の平均。ただし出品が少ないと
  // 1人の強気な値付け・古いまま更新されていない出品がそのまま「相場」に
  // 見えてしまう（サポートカードで実例あり、フルアヘッドの参考価格と
  // 大きくズレた。2026-09-26）。グラフの点はもっと緩いしきい値
  // （min_samples_publish_asking、getPriceHistory 側）でそのまま出すが、
  // 見出しの金額はここでも最低3件を要求し、足りなければ売れた価格の
  // 平均にフォールバックする（サポートカードは販売中の出品が少なく、
  // 販売中の平均だけにすると15枚中1枚しか相場が出なかった経緯はそのまま）。
  const MIN_ASKING_FOR_HEADLINE = 3;
  const basisOf = (row: PriceRow | undefined): PriceBasis | null =>
    row?.average_asking_price != null && row.asking_count >= MIN_ASKING_FOR_HEADLINE
      ? "asking"
      : row?.average_price != null
        ? "sold"
        : null;
  const basis = basisOf(today);
  // 「販売中の平均」は、見出しと同じく最低3件を要求する。2件などの薄い
  // 出品数だと、1人の値付けが入れ替わるだけで平均が大きく動き、
  // 増減がノイズで+/-反転して見えることがあった（2026-10-04）。
  const valueOf = (row: PriceRow | undefined, use = basis): number | null =>
    use === "asking"
      ? row?.average_asking_price != null && row.asking_count >= MIN_ASKING_FOR_HEADLINE
        ? row.average_asking_price
        : null
      : use === "sold"
        ? (row?.average_price ?? null)
        : null;

  item.display_basis = basis;
  item.display_price = valueOf(today);

  // 今日は相場が出せなかったカード。直近2週間で最後に出た相場を、日付つきで見せる。
  // 増減はそこで止まっているので出さない（古い数字との比較は誤解のもと）。
  if (item.display_price === null && recent) {
    // 直近の相場は売れた価格だけ（recentPrices 参照）。販売中の平均は使わない
    const value = valueOf(recent, "sold");
    if (value !== null) {
      item.display_price = value;
      item.display_basis = "sold";
      item.display_date = recent.date;
      return item;
    }
  }

  // 増減は常に「販売中の平均」（グラフの主役の線）同士で比べる。
  // 以前は見出しの金額と同じ指標（出品が少ない日は成約平均に切り替わる）で
  // 出していたが、それだと比較先の日によっては見出し・グラフと向きが
  // 食い違って見えることがあった（2026-10-04、追跡開始直後の成約が
  // 薄い日と比べて「30日間 +1,939円」が出たのに、グラフは下落していた）。
  // 「今まさに出品されている金額」同士を比べれば、グラフの線と必ず一致する。
  const askingToday = valueOf(today, "asking");

  const diff = computeDiff(askingToday, valueOf(prev, "asking"));
  if (diff.amount !== null && diff.ratio !== null) {
    const sign = diff.amount >= 0 ? "+" : "";
    item.diff_amount = diff.amount;
    item.diff_ratio = diff.ratio;
    item.diff_label = `${sign}${diff.amount.toLocaleString("ja-JP")}円 (${sign}${diff.ratio.toFixed(1)}%)`;
  }

  const diff7 = computeDiff(askingToday, valueOf(at7, "asking"));
  item.change_7d_amount = diff7.amount;
  item.change_7d_ratio = diff7.ratio;

  const diff30 = computeDiff(askingToday, valueOf(at30, "asking"));
  item.change_30d_amount = diff30.amount;
  item.change_30d_ratio = diff30.ratio;

  const diff60 = computeDiff(askingToday, valueOf(at60, "asking"));
  item.change_60d_amount = diff60.amount;
  item.change_60d_ratio = diff60.ratio;
  const diff90 = computeDiff(askingToday, valueOf(at90, "asking"));
  item.change_90d_amount = diff90.amount;
  item.change_90d_ratio = diff90.ratio;

  return item;
}

function toSummary(
  card: CardRow,
  latest: Map<string, PriceRow> | undefined,
  prev: Map<string, PriceRow> | undefined,
  at7: Map<string, PriceRow> | undefined,
  at30: Map<string, PriceRow> | undefined,
  recent: Map<string, PriceRow> | undefined,
  at60?: Map<string, PriceRow>,
  at90?: Map<string, PriceRow>,
): CardSummary {
  const conditions = PRICED_GRADES.map((grade) =>
    conditionPrice(
      grade,
      latest?.get(grade),
      prev?.get(grade),
      at7?.get(grade),
      at30?.get(grade),
      recent?.get(grade),
      at60?.get(grade),
      at90?.get(grade),
    ),
  );
  const overall = conditions.find((c) => c.grade === GRADE_ALL) ?? null;
  const todayAll = latest?.get(GRADE_ALL);

  return {
    id: card.id,
    konami_image_key: card.konami_image_key,
    card_id: card.card_id,
    name: card.name,
    rarity: card.rarity,
    is_parallel: card.is_parallel,
    card_type: card.card_type,
    battle_type: card.battle_type,
    series: card.series,
    // 公式の画像URLは画面へ渡さない。ブラウザが直接公式を叩かないよう、
    // 自前で配っている画像のパスに置き換える（card_images / 0016）。
    // 値が入っているかどうかは「その面の画像があるか」の目印としても使われる
    image_front_url: card.image_front_url
      ? `/img/cards/${card.konami_image_key}/front-large.webp`
      : null,
    image_front_path: card.image_front_path,
    image_back_url: card.image_back_url
      ? `/img/cards/${card.konami_image_key}/back-large.webp`
      : null,
    official_url: card.official_url,
    is_active: card.is_active,
    // models.Card の同名プロパティと同じ判定
    is_master_complete: Boolean(card.card_id && card.name),
    first_seen_at: card.first_seen_at,
    last_seen_at: card.last_seen_at,

    // 上位の項目は「すべて」の値
    median_price: overall?.median_price ?? null,
    average_price: overall?.average_price ?? null,
    average_asking_price: overall?.average_asking_price ?? null,
    display_price: overall?.display_price ?? null,
    display_basis: overall?.display_basis ?? null,
    display_date: overall?.display_date ?? null,
    sample_count: overall?.sample_count ?? null,
    confidence: overall?.confidence ?? null,
    surugaya_buy_price: todayAll?.surugaya_buy_price ?? null,
    lowest_asking_price: overall?.lowest_asking_price ?? null,
    asking_count: overall?.asking_count ?? null,
    price_date: todayAll?.date ?? null,
    diff_amount: overall?.diff_amount ?? null,
    diff_ratio: overall?.diff_ratio ?? null,
    diff_label: overall?.diff_label ?? "",

    conditions,
    // ショップ参考価格は summarize() が別に取って上書きする。ここは空を返す
    shop_price: null,
  };
}

/**
 * `withLongTermChange` を true にすると7日・30日の変動も出す。
 * 追加のクエリは2本だけ（枚数によらず1回でまとめて引く）なので、
 * その2つを画面に出すところ（詳細ページ・ホーム）では付けてよい。
 * カード一覧のタイルは使わないので既定では引かない。
 */
async function summarize(
  cards: CardRow[],
  withLongTermChange = false,
): Promise<CardSummary[]> {
  const ids = cards.map((c) => c.id);
  const empty = () => Promise.resolve(new Map<number, Map<string, PriceRow>>());
  const [latest, prev, at7, at30, recent, shop, at60, at90] = await Promise.all([
    latestPrices(ids),
    pricesAtOffset(ids, 1),
    withLongTermChange ? pricesAtOffset(ids, 7) : Promise.resolve(new Map<number, Map<string, PriceRow>>()),
    withLongTermChange ? pricesAtOffset(ids, 30) : Promise.resolve(new Map<number, Map<string, PriceRow>>()),
    recentPrices(ids),
    // 表がまだ無い・読めないときも、相場の表示を止めない
    shopPrices(ids).catch(() => new Map<number, ShopPrice>()),
    // 60日・90日（一覧の値上がり・値下がり順の期間タブ用。2026-11-16）
    withLongTermChange ? pricesAtOffset(ids, 60) : empty(),
    withLongTermChange ? pricesAtOffset(ids, 90) : empty(),
  ]);
  return cards.map((c) => ({
    ...toSummary(
      c,
      latest.get(c.id),
      prev.get(c.id),
      at7.get(c.id),
      at30.get(c.id),
      recent.get(c.id),
      at60.get(c.id),
      at90.get(c.id),
    ),
    shop_price: shop.get(c.id) ?? null,
  }));
}

// ---------------------------------------------------------------- 一覧

export type CardListParams = {
  q?: string | null;
  series?: string | null;
  rarity?: string | null;
  card_type?: string | null;
  is_parallel?: boolean | null;
  include_inactive?: boolean;
  /** true なら、値段が付いているカードだけを返す */
  has_price?: boolean;
  sort?: string;
  /** 7日・30日の変動も出すか（クエリが2本増える） */
  long_term?: boolean;
  page?: number;
  per_page?: number;
};

export async function getCards(params: CardListParams = {}): Promise<CardListResponse> {
  const sort = (SORT_KEYS as readonly string[]).includes(params.sort ?? "")
    ? (params.sort as SortKey)
    : "card_id";
  const page = Math.max(1, params.page ?? 1);
  const perPage = Math.min(200, Math.max(1, params.per_page ?? 50));

  const where: string[] = [];
  const values: unknown[] = [];
  /** 値を1つ積んで、その位置（$1 など）を返す。 */
  const bind = (value: unknown): string => {
    values.push(value);
    return `$${values.length}`;
  };

  if (!params.include_inactive) where.push("is_active is true");
  if (params.q) {
    // 同じ値を2箇所で使うので、位置を1つだけ取って使い回す
    const p = bind(`%${params.q}%`);
    where.push(`(name ilike ${p} or card_id ilike ${p})`);
  }
  if (params.series) where.push(`series = ${bind(params.series)}`);
  if (params.rarity) where.push(`rarity = ${bind(params.rarity)}`);
  if (params.card_type) where.push(`card_type = ${bind(params.card_type)}`);
  if (params.is_parallel !== undefined && params.is_parallel !== null) {
    where.push(`is_parallel = ${bind(params.is_parallel)}`);
  }
  // 値段が付いていないカードを一覧から外す。
  // Yahoo!フリマに単品出品が無いカードは「データなし」が並ぶだけで、
  // 相場表としては見る意味がないため。
  if (params.has_price) {
    where.push(`exists (
      select 1 from daily_prices d
       where d.card_pk = cards.id
         and (d.average_price is not null or d.lowest_asking_price is not null)
    )`);
  }

  const whereSql = where.length ? "where " + where.join(" and ") : "";

  const totalRows = await query<{ total: number }>(
    `select count(*)::int as total from cards ${whereSql}`,
    values,
  );
  const total = totalRows[0]?.total ?? 0;

  // カード番号順は「新しい弾が先、その中は番号順」。
  //
  // ただ番号順に並べると A01-001〜060 で1ページが埋まりきり、2弾が丸ごと
  // 2ページ目に隠れる（1弾がちょうど60枚、1ページも60枚のため）。
  // 新しい弾を見に来た人が「2弾が無い」と受け取ってしまう。
  //
  // 弾は番号の頭3文字（A01 / A02）で見る。series は "10弾" が来ると
  // 文字の並びで "2弾" より前に出てしまうが、番号は桁がそろっているので
  // そのまま逆順にできる。
  const orderSql =
    sort === "recent"
      ? "order by first_seen_at desc"
      : "order by (card_id is null), substring(card_id from 1 for 3) desc, card_id, konami_image_key";

  // 相場に依存しない並びはSQLで、相場に依存する並びは取得後に組み立ててから行う
  let cards: CardRow[];
  if (PRICE_SORTS.has(sort)) {
    cards = await query<CardRow>(`select ${CARD_COLUMNS} from cards ${whereSql} ${orderSql}`, values);
  } else {
    cards = await query<CardRow>(
      `select ${CARD_COLUMNS} from cards ${whereSql} ${orderSql} offset $${values.length + 1} limit $${values.length + 2}`,
      [...values, (page - 1) * perPage, perPage],
    );
  }

  let items = await summarize(cards, params.long_term ?? false);

  if (PRICE_SORTS.has(sort)) {
    const valueOf = (item: CardSummary): number | null => {
      if (sort === "price_desc" || sort === "price_asc") return effectivePrice(item);
      if (sort === "buyback_desc") return item.surugaya_buy_price;
      return item.diff_ratio;
    };
    const descending = sort.endsWith("_desc");
    items.sort((a, b) => {
      const av = valueOf(a);
      const bv = valueOf(b);
      // 値なしは常に末尾へ
      if (av === null && bv === null) return 0;
      if (av === null) return 1;
      if (bv === null) return -1;
      return descending ? bv - av : av - bv;
    });
    items = items.slice((page - 1) * perPage, page * perPage);
  }

  return { total, page, per_page: perPage, items };
}

// ---------------------------------------------------------------- 詳細

/** card_id（A01-001）でも konami_image_key でも内部IDでも引けるようにする。 */
async function resolveCard(identifier: string): Promise<CardRow | null> {
  const numeric = /^\d+$/.test(identifier) ? Number(identifier) : -1;
  const rows = await query<CardRow>(
    `select ${CARD_COLUMNS} from cards
      where card_id = $1 or konami_image_key = $1 or id = $2
      limit 1`,
    [identifier, numeric],
  );
  return rows[0] ?? null;
}

/**
 * ホームのタイルに出すグラフ用の履歴。
 *
 * 詳細ページと同じ形のグラフを出すので、詳細ページと同じ PricePoint を返す。
 * 相場は「美品」を見せているので、それが無いカードだけ「すべて」で埋める。
 * カードごとに引くとDBへの往復が枚数ぶん発生するので1回のクエリでまとめて取る。
 */
export async function getMiniHistories(
  cardIds: number[],
  days = 30,
  source = "yahoo_flea",
): Promise<Record<number, PricePoint[]>> {
  if (cardIds.length === 0) return {};

  const rows = await query<PricePoint & { card_pk: number }>(
    `select card_pk, date, median_price, average_price, min_price, max_price, sample_count,
            excluded_count, window_days, confidence, lowest_asking_price, asking_count,
            average_asking_price,
            condition_grade, surugaya_buy_price
       from daily_prices
      where card_pk = any($1::int[])
        and source = $2
        and condition_grade = any($3::text[])
        and date >= (timezone('Asia/Tokyo', now())::date - $4::int)
      order by card_pk, condition_grade, date`,
    [cardIds, source, [GRADE_MINT, GRADE_ALL], days],
  );

  const byGrade = new Map<string, Map<number, PricePoint[]>>();
  for (const r of rows) {
    let per = byGrade.get(r.condition_grade);
    if (!per) byGrade.set(r.condition_grade, (per = new Map()));
    const list = per.get(r.card_pk) ?? [];
    list.push(r);
    per.set(r.card_pk, list);
  }

  const mint = byGrade.get(GRADE_MINT) ?? new Map<number, PricePoint[]>();
  const all = byGrade.get(GRADE_ALL) ?? new Map<number, PricePoint[]>();
  const out: Record<number, PricePoint[]> = {};
  // 線に載る点（販売中の平均か、売れた価格の平均）がいくつあるか。
  // 値が入っていない日は線の材料にならないので、行数ではなくこちらで数える。
  const plottable = (list: PricePoint[]) =>
    Math.max(
      list.filter((x) => x.average_asking_price !== null).length,
      list.filter((x) => x.average_price !== null).length,
    );

  for (const id of cardIds) {
    const m = mint.get(id) ?? [];
    const a = all.get(id) ?? [];
    // 美品と「すべて」の、点が多いほうを使う（同数なら美品）。
    // 1日ぶんしか無いカードも返す。以前は2点以上ないと返さず、
    // 追跡を始めたばかりのカードだけグラフが丸ごと消えて、
    // 並べたときに1枚だけ背が低くなっていた。点1つなら丸を1つ描く。
    const series = plottable(m) >= plottable(a) && plottable(m) >= 1 ? m : a;
    if (plottable(series) >= 1) out[id] = series;
  }
  return out;
}

export async function getCard(identifier: string): Promise<CardSummary | null> {
  const card = await resolveCard(identifier);
  if (!card) return null;
  const [summary] = await summarize([card], true);
  return summary;
}

export async function getPriceHistory(
  identifier: string,
  options: { range?: string; source?: string; condition?: string } = {},
): Promise<PriceHistoryResponse | null> {
  const range = options.range && range_ok(options.range) ? options.range : "30d";
  const source = options.source ?? "yahoo_flea";
  const condition = (PRICED_GRADES as string[]).includes(options.condition ?? "")
    ? (options.condition as string)
    : GRADE_ALL;

  const card = await resolveCard(identifier);
  if (!card) return null;

  const days = RANGE_DAYS[range];
  const values: unknown[] = [card.id, source, condition];
  let sinceSql = "";
  if (days !== null && days !== undefined) {
    // 相場の日付は日本時間で付けているので、絞り込みもJSTの今日を基準にする
    sinceSql = `and date >= (timezone('Asia/Tokyo', now())::date - $4::int)`;
    values.push(days);
  }

  const points = await query<PricePoint>(
    `select date, median_price, average_price, min_price, max_price, sample_count,
            excluded_count, window_days, confidence, lowest_asking_price, asking_count,
            average_asking_price,
            condition_grade, surugaya_buy_price
       from daily_prices
      where card_pk = $1 and source = $2 and condition_grade = $3 ${sinceSql}
      order by date`,
    values,
  );

  return {
    card_id: card.card_id,
    konami_image_key: card.konami_image_key,
    source,
    condition_grade: condition,
    range,
    points,
  };
}

function range_ok(value: string): boolean {
  return Object.prototype.hasOwnProperty.call(RANGE_DAYS, value);
}

export async function getSales(
  identifier: string,
  options: {
    source?: string;
    limit?: number;
    include_excluded?: boolean;
    condition?: string;
  } = {},
): Promise<SalesResponse | null> {
  const source = options.source ?? "yahoo_flea";
  const limit = Math.min(200, Math.max(1, options.limit ?? 60));
  const condition = (PRICED_GRADES as string[]).includes(options.condition ?? "")
    ? (options.condition as string)
    : GRADE_ALL;

  const card = await resolveCard(identifier);
  if (!card) return null;

  // 出品から30日を過ぎても売れ残っている「販売中」は、強気な値付けのまま
  // 放置されがちで相場より高い（daily_pricing.py の MAX_LISTING_AGE_DAYS と
  // 同じ理由）。売れた・取り下げた出品や、出品日が取れない出品は外さない。
  const staleOpenFilter =
    `(listing_status != 'open' or listed_at is null or ` +
    `listed_at >= now() - interval '${STALE_OPEN_DAYS} days')`;

  const filters: string[] = ["card_pk = $1", "source = $2", staleOpenFilter];
  const values: unknown[] = [card.id, source];
  if (!options.include_excluded) filters.push("is_adopted is true");
  if (condition !== GRADE_ALL) {
    values.push(condition);
    filters.push(`condition_grade = $${values.length}`);
  }

  const rows = await query<SaleListingOut & { item_condition: string | null }>(
    `select id, source, external_id, url, title, price, sold_at, item_condition,
            match_score, is_adopted, exclusion_reason, listing_status,
            condition_grade, collected_at
       from sale_listings
      where ${filters.join(" and ")}
      order by is_adopted desc,
               (listing_status = 'open') desc,
               case when listing_status = 'sold' then price end desc nulls last,
               sold_at desc nulls last,
               id desc
      limit $${values.length + 1}`,
    [...values, limit],
  );

  // 内訳も、表示している状態に合わせて絞る（表と数が食い違わないように）
  const countFilters: string[] = ["card_pk = $1", "source = $2", staleOpenFilter];
  const countValues: unknown[] = [card.id, source];
  if (condition !== GRADE_ALL) {
    countValues.push(condition);
    countFilters.push(`condition_grade = $${countValues.length}`);
  }
  const counts = await query<{ exclusion_reason: string | null; count: number }>(
    `select exclusion_reason, count(*)::int as count
       from sale_listings
      where ${countFilters.join(" and ")}
      group by exclusion_reason`,
    countValues,
  );

  const breakdown: Record<string, number> = {};
  for (const row of counts) breakdown[row.exclusion_reason ?? "adopted"] = row.count;

  return {
    card_id: card.card_id,
    adopted_count: breakdown["adopted"] ?? 0,
    excluded_count: Object.entries(breakdown)
      .filter(([key]) => key !== "adopted")
      .reduce((sum, [, value]) => sum + value, 0),
    breakdown,
    items: rows.map((row) => ({
      ...row,
      item_condition_label: row.item_condition
        ? (CONDITION_LABEL[row.item_condition.trim().toLowerCase()] ?? row.item_condition)
        : "不明",
    })),
  };
}

/**
 * ホームの「追跡中の出品」。最新の日の検索で見えた、採用した販売中の出品の件数（アイカツと同じ数え方）。
 * 2026-12-13〜。以前はカードごとの「販売中の件数」（相場の平均に使う、出品から30日以内のものだけ）を
 * 足していたので、古い売れ残りが抜けて 171件と少なく出ていた（実際は毎晩約1,800件を採用している）。
 * 表示だけの変更で、相場の計算は変えない。
 */
export async function getTrackedListingCount(source = "yahoo_flea"): Promise<number> {
  const rows = await query<{ n: number }>(
    `select count(*)::int as n
       from sale_listings
      where source = $1
        and is_adopted is true
        and listing_status = 'open'
        and (last_seen_at at time zone 'Asia/Tokyo')::date =
            (select max((last_seen_at at time zone 'Asia/Tokyo')::date) from sale_listings where source = $1)`,
    [source],
  );
  return rows[0]?.n ?? 0;
}

// ---------------------------------------------------------------- 管理画面

export async function getBatches(limit = 30, name?: string): Promise<BatchOut[]> {
  const values: unknown[] = [Math.min(200, Math.max(1, limit))];
  let where = "";
  if (name) {
    where = "where name = $2";
    values.push(name);
  }
  return query<BatchOut>(
    `select id, name, status, started_at, finished_at, stats, error
       from batches ${where} order by started_at desc limit $1`,
    values,
  );
}

export async function getLogs(
  options: { status?: string | null; limit?: number } = {},
): Promise<CrawlLogOut[]> {
  const values: unknown[] = [];
  let where = "";
  if (options.status) {
    values.push(options.status);
    where = `where status = $${values.length}`;
  }
  values.push(Math.min(1000, Math.max(1, options.limit ?? 200)));
  return query<CrawlLogOut>(
    `select id, batch_id, job_name, card_pk, target_url, status, http_status, message,
            fetched_count, adopted_count, excluded_count, started_at, duration_ms
       from crawl_logs ${where} order by started_at desc limit $${values.length}`,
    values,
  );
}

export async function getMasterStatus(limit = 100): Promise<MasterStatus> {
  const [totals] = await query<{ complete: number; total: number }>(
    `select count(*) filter (where card_id is not null and name is not null)::int as complete,
            count(*)::int as total
       from cards`,
  );
  const incomplete = await query<CardRow>(
    `select ${CARD_COLUMNS} from cards
      where card_id is null or name is null
      order by card_type, rarity, konami_image_key
      limit $1`,
    [Math.min(500, Math.max(1, limit))],
  );
  return {
    complete: totals?.complete ?? 0,
    total: totals?.total ?? 0,
    incomplete_cards: incomplete.map((c) => toSummary(c, undefined, undefined, undefined, undefined, undefined)),
  };
}
