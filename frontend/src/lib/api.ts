// 画面がデータを取るための入口。
//
// 以前は FastAPI を HTTP で叩いていたが、Vercel は Python を動かせないため
// Neon を直接読む形にした（実体は lib/queries.ts）。
// ページ側が「失敗してもページ全体を落とさない」書き方をそのまま使えるよう、
// 戻り値の形（ApiResult）は変えていない。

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
  return attempt("カード一覧", () => queries.getCards(params));
}

export function fetchMiniHistories(
  cardIds: number[],
  days = 30,
): Promise<ApiResult<Record<number, PricePoint[]>>> {
  return attempt("ホームのグラフ", () => queries.getMiniHistories(cardIds, days));
}

export function fetchCard(identifier: string): Promise<ApiResult<CardSummary>> {
  return attempt("カード", () => queries.getCard(identifier));
}

export function fetchPriceHistory(
  identifier: string,
  options: { range?: string; source?: string; condition?: string },
): Promise<ApiResult<PriceHistoryResponse>> {
  return attempt("価格推移", () => queries.getPriceHistory(identifier, options));
}

export function fetchSales(
  identifier: string,
  options: { source?: string; limit?: number; include_excluded?: boolean; condition?: string },
): Promise<ApiResult<SalesResponse>> {
  return attempt("出品・取引の明細", () => queries.getSales(identifier, options));
}

export function fetchBatches(limit = 30, name?: string): Promise<ApiResult<BatchOut[]>> {
  return attempt("バッチ履歴", () => queries.getBatches(limit, name));
}

export function fetchLogs(options: {
  status?: string | null;
  limit?: number;
}): Promise<ApiResult<CrawlLogOut[]>> {
  return attempt("取得ログ", () => queries.getLogs(options));
}

export function fetchMasterStatus(limit = 100): Promise<ApiResult<MasterStatus>> {
  return attempt("マスタ整備状況", () => queries.getMasterStatus(limit));
}
