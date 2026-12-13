// 画面がデータを取るための入口。
//
// 以前は FastAPI を HTTP で叩いていたが、Vercel は Python を動かせないため
// Neon を直接読む形にした（実体は lib/queries.ts）。
// ページ側が「失敗してもページ全体を落とさない」書き方をそのまま使えるよう、
// 戻り値の形（ApiResult）は変えていない。

import { unstable_cache } from "next/cache";
import { cache as perRequest } from "react";
import { query } from "@/lib/db";
import * as queries from "@/lib/queries";
import type {
  BatchOut,
  CardListResponse,
  CardSummary,
  CrawlLogOut,
  MasterStatus,
  PriceHistoryResponse,
  PricePoint,
  SalesResponse,
  ShopPriceHistoryResponse,
  ShopPricePoint,
} from "@/lib/types";

// ok を持たせているのは、TypeScript が error の真偽だけでは絞り込めないため
// （空文字も string なので data の null を除外できない）。
export type ApiResult<T> =
  | { ok: true; data: T; error: null }
  | { ok: false; data: null; error: string; missing?: boolean };

/**
 * 作り置きのページ用。取れなかったら例外にする。
 *
 * 公開ページは毎日の更新のあとに1回だけ作って保存する（F2、2026-11-04）。
 * DBが一時的に落ちているときにエラー表示のまま作ると、それが次の更新まで
 * 丸1日出続けてしまう。例外にすれば、作り直しは失敗扱いになり、
 * 前の日の作り置きがそのまま出続ける（初めて作るページなら、次に開いたときに
 * もう一度作り直す）。
 */
export function orThrow<T>(res: ApiResult<T>): T {
  if (!res.ok) throw new Error(res.error);
  return res.data;
}

/**
 * 同じ問い合わせの結果を使い回す時間（秒）。
 *
 * ページを開くたびにシンガポールのDBへ何往復もしていて、そのぶんだけ
 * 表示が遅れていた。1ページで6〜9本の問い合わせが走る。
 * データが変わったときの入れ替えは下の「版」が受け持つので、長めでよい。
 *
 * 1時間 → 6時間（2026-11-02）。期限が切れるたびにDBが起こされ、
 * Neon は一度起きると5分は動き続けて課金されるため。
 * 6時間 → 25時間（2026-11-04）。ページを毎日の更新のあとに作り直す形（F2）に
 * したので、入れ替えは札（DATA_TAG）で行う。時間は、作り直しの合図が
 * 届かなかった日の保険（ページの作り直しの間隔もこれに揃う）。
 */
const TTL = 25 * 3600;

/**
 * 「版」を確かめ直す間隔（秒）。
 *
 * 以前は版をページを開くたびに引いていた（下の perRequest は1回の表示の中で
 * 使い回すだけ）。そのため、ほかの結果をいくら使い回しても、人やロボットが
 * 数分おきに来るだけで毎回DBへ3本の問い合わせが飛び、Neon が一日中眠らず
 * 動き続けていた（2026-11-01〜02 の監視グラフで、ほぼ常時稼働・1日半で
 * 5.85 CU時間。ページは Next.js が private, no-store を付けるため、
 * middleware の s-maxage も効いていなかった）。
 * 版そのものも30分は使い回す。夜の更新が画面に出るのが最大30分遅れるだけで、
 * 日次の相場なので実害は無い。
 * 30分 → 25時間（2026-11-04、F2）。入れ替えは札（DATA_TAG）で行う。
 */
const VERSION_TTL = 25 * 3600;

/**
 * 使い回している結果すべてに付ける札。
 *
 * 2026-11-04 から、公開ページは「毎日の更新のあとに1回だけ作り、あとは作り置きを
 * 出す」形にした（docs/03_todo.md の F2）。毎日の更新の最後に /api/revalidate が
 * この札ごと捨てて、ページを作り直させる。時間（TTL）での入れ替えは保険。
 */
export const DATA_TAG = "kadosoba-data";

/**
 * データの版。daily_prices が最後に書き換わった時刻。
 *
 * 使い回す結果の鍵にこれを混ぜる。毎晩の更新や、手で入れ直した直後でも
 * 版が変わるので、古い結果を返さない（版自体は VERSION_TTL ごとに確かめ直すので、
 * 反映は最大30分遅れる）。
 *
 * 以前は時間だけで入れ替えていた。しかも期限切れの1回目は古い結果を返して
 * 裏で作り直す仕組みのため、入れ直したあとも2回開くまで古い数字が出ていた。
 *
 * 軽い問い合わせ1本だけで、1回の表示につき1回しか引かない。
 */
const readDataVersion = unstable_cache(async (): Promise<string> => {
  try {
    // フリマの相場（daily_prices）・ショップの販売価格（shop_prices）・
    // カードマスタ（cards）の、どれが更新されても版が変わるようにする。
    // 以前は daily_prices だけを見ていたので、ショップ価格を取り込んでも版が変わらず、
    // 取り込む前の古い保存結果（ショップ価格が入っていない形）が最大1時間使われ続けた
    // （shop_prices を追加）。同じ理由で、プロモカードの手動追加・画像登録・
    // 名前修正をしても版が変わらず、画面が「画像なし」のまま1時間残る不具合が
    // あった（2026-10-11、ユーザー指摘で発覚。cards を追加）。
    // shop_prices・cards は、表がまだ無い環境でも止まらないよう、別に引いて
    // 空なら無視する。
    const rows = await query<{ v: string | null }>(
      "select max(updated_at)::text as v from daily_prices",
    );
    let shopVersion = "";
    try {
      const shop = await query<{ v: string | null }>(
        "select max(fetched_at)::text as v from shop_prices",
      );
      shopVersion = shop[0]?.v ?? "";
    } catch {
      // 表が無い・読めないときは、ショップ側の版は無いものとして扱う
    }
    let cardsVersion = "";
    try {
      const cards = await query<{ v: string | null }>(
        "select max(updated_at)::text as v from cards",
      );
      cardsVersion = cards[0]?.v ?? "";
    } catch {
      // 同上
    }
    return `${rows[0]?.v ?? "none"}|${shopVersion}|${cardsVersion}`;
  } catch {
    // 版が取れなくても表示は止めない。そのときは時間だけで入れ替わる
    return "unknown";
  }
}, ["dataVersion"], { revalidate: VERSION_TTL, tags: [DATA_TAG] });

const dataVersion = perRequest(() => readDataVersion());

/** 結果を使い回す。版と引数がそのまま鍵の一部になる（Next.js が面倒を見る） */
function cache<A extends unknown[], R>(name: string, fn: (...args: A) => Promise<R>, ttl = TTL) {
  const cached = unstable_cache(
    (_version: string, ...args: A) => fn(...args),
    [name],
    { revalidate: ttl, tags: [DATA_TAG] },
  );
  return async (...args: A): Promise<R> => cached(await dataVersion(), ...args);
}

const getCards = cache("getCards", queries.getCards);
const getMiniHistories = cache("getMiniHistories", queries.getMiniHistories);
const getMiniShopHistories = cache("getMiniShopHistories", queries.getMiniShopHistories);
const getCard = cache("getCard", queries.getCard);
const getPriceHistory = cache("getPriceHistory", queries.getPriceHistory);
const getShopPriceHistory = cache("getShopPriceHistory", queries.getShopPriceHistory);
const getSales = cache("getSales", queries.getSales);
const getMasterStatus = cache("getMasterStatus", queries.getMasterStatus);
// 「最終更新」（ホームの更新状態）。以前は60秒で、ホームが開かれるたびに
// ほぼ毎回DBを起こしていたので、版と同じにする（2026-11-02。F2 以後は25時間）
const getBatches = cache("getBatches", queries.getBatches, VERSION_TTL);

/** DBが落ちていてもページ全体が500にならないよう、必ず結果オブジェクトで返す。 */
async function attempt<T>(what: string, run: () => Promise<T | null>): Promise<ApiResult<T>> {
  try {
    const data = await run();
    if (data === null) {
      return { ok: false, data: null, error: `${what}が見つかりません`, missing: true };
    }
    return { ok: true, data, error: null };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    // 中身は画面に出さない（ErrorBox は説明文だけ）。Vercel の Logs で見られる
    console.error(`[api] ${what}を取得できません: ${message}`);
    return { ok: false, data: null, error: `${what}を取得できません` };
  }
}

export function fetchCards(params: queries.CardListParams = {}): Promise<ApiResult<CardListResponse>> {
  return attempt("カード一覧", () => getCards(params));
}

/**
 * 条件に合うカードを全部取る（1回200枚までなので、足りなければ続きを取る）。
 *
 * 一覧・ランキングの絞り込みや並び替えは、作り置きのページの上でブラウザ側で
 * 行うため、全カードを1回で渡す必要がある。
 */
export function fetchAllCards(
  params: Omit<queries.CardListParams, "page" | "per_page"> = {},
): Promise<ApiResult<CardSummary[]>> {
  return attempt("カード一覧", async () => {
    const items: CardSummary[] = [];
    for (let page = 1; page <= 20; page++) {
      const res = await getCards({ ...params, page, per_page: 200 });
      items.push(...res.items);
      if (items.length >= res.total || res.items.length === 0) break;
    }
    return items;
  });
}

export function fetchMiniHistories(
  cardIds: number[],
  days = 30,
): Promise<ApiResult<Record<number, PricePoint[]>>> {
  return attempt("ホームのグラフ", () => getMiniHistories(cardIds, days));
}

export function fetchMiniShopHistories(
  cardIds: number[],
  days = 30,
): Promise<ApiResult<Record<number, ShopPricePoint[]>>> {
  return attempt("ホームのショップ参考価格グラフ", () => getMiniShopHistories(cardIds, days));
}

export function fetchCard(identifier: string): Promise<ApiResult<CardSummary>> {
  return attempt("カード", () => getCard(identifier));
}

export function fetchPriceHistory(
  identifier: string,
  options: { range?: string; source?: string; condition?: string },
): Promise<ApiResult<PriceHistoryResponse>> {
  return attempt("価格推移", () => getPriceHistory(identifier, options));
}

export function fetchShopPriceHistory(
  identifier: string,
  options: { days?: number; shop?: string } = {},
): Promise<ApiResult<ShopPriceHistoryResponse>> {
  return attempt("ショップ参考価格の推移", () => getShopPriceHistory(identifier, options));
}

export function fetchSales(
  identifier: string,
  options: { source?: string; limit?: number; include_excluded?: boolean; condition?: string },
): Promise<ApiResult<SalesResponse>> {
  return attempt("出品・取引の明細", () => getSales(identifier, options));
}

export function fetchTrackedListingCount(): Promise<ApiResult<number>> {
  return attempt("追跡中の出品", () => queries.getTrackedListingCount());
}

export function fetchBatches(limit = 30, name?: string): Promise<ApiResult<BatchOut[]>> {
  return attempt("バッチ履歴", () => getBatches(limit, name));
}

export function fetchLogs(options: {
  status?: string | null;
  limit?: number;
}): Promise<ApiResult<CrawlLogOut[]>> {
  return attempt("取得ログ", () => queries.getLogs(options));
}

export function fetchMasterStatus(limit = 100): Promise<ApiResult<MasterStatus>> {
  return attempt("マスタ整備状況", () => getMasterStatus(limit));
}
