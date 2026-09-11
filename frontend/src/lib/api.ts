// 画面がデータを取るための入口。
//
// 以前は FastAPI を HTTP で叩いていたが、Vercel は Python を動かせないため
// Neon を直接読む形にした（実体は lib/queries.ts）。
// ページ側が「失敗してもページ全体を落とさない」書き方をそのまま使えるよう、
// 戻り値の形（ApiResult）は変えていない。

import { unstable_cache } from "next/cache";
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
} from "@/lib/types";

// ok を持たせているのは、TypeScript が error の真偽だけでは絞り込めないため
// （空文字も string なので data の null を除外できない）。
export type ApiResult<T> =
  | { ok: true; data: T; error: null }
  | { ok: false; data: null; error: string };

/**
 * 同じ問い合わせの結果を使い回す時間（秒）。
 *
 * 相場は毎晩1回しか変わらないので、10分のあいだ古い数字が出ても困らない。
 * ページを開くたびにシンガポールのDBへ何往復もしていて、そのぶんだけ
 * 表示が遅れていた。1ページで6〜9本の問い合わせが走る。
 */
const TTL = 600;

/** 結果を使い回す。引数もそのまま鍵の一部になる（Next.js が面倒を見る） */
function cache<A extends unknown[], R>(name: string, fn: (...args: A) => Promise<R>, ttl = TTL) {
  return unstable_cache(fn, [name], { revalidate: ttl });
}

const getCards = cache("getCards", queries.getCards);
const getMiniHistories = cache("getMiniHistories", queries.getMiniHistories);
const getCard = cache("getCard", queries.getCard);
const getPriceHistory = cache("getPriceHistory", queries.getPriceHistory);
const getSales = cache("getSales", queries.getSales);
const getMasterStatus = cache("getMasterStatus", queries.getMasterStatus);
// 「最終更新」は管理画面でも見る。実行した直後に古い表示が残ると困るので短め
const getBatches = cache("getBatches", queries.getBatches, 60);

/** DBが落ちていてもページ全体が500にならないよう、必ず結果オブジェクトで返す。 */
async function attempt<T>(what: string, run: () => Promise<T | null>): Promise<ApiResult<T>> {
  try {
    const data = await run();
    if (data === null) {
      return { ok: false, data: null, error: `${what}が見つかりません` };
    }
    return { ok: true, data, error: null };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return { ok: false, data: null, error: `${what}を取得できません\n${message}` };
  }
}

export function fetchCards(params: queries.CardListParams = {}): Promise<ApiResult<CardListResponse>> {
  return attempt("カード一覧", () => getCards(params));
}

export function fetchMiniHistories(
  cardIds: number[],
  days = 30,
): Promise<ApiResult<Record<number, PricePoint[]>>> {
  return attempt("ホームのグラフ", () => getMiniHistories(cardIds, days));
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

export function fetchSales(
  identifier: string,
  options: { source?: string; limit?: number; include_excluded?: boolean; condition?: string },
): Promise<ApiResult<SalesResponse>> {
  return attempt("出品・取引の明細", () => getSales(identifier, options));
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
