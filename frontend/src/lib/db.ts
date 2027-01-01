// Neon（クラウドPostgreSQL）への接続。
//
// 以前は FastAPI 経由でデータを取っていたが、Vercel は Python を動かせないため
// 画面から直接DBを読む形にした。FastAPI はローカルの管理作業用に残してある。
//
// DATABASE_URL は backend/.env と GitHub Actions で共有しているものをそのまま使う。
// そちらは SQLAlchemy 用に postgresql+psycopg:// と書かれているので、ここで外す。

import { neon, type NeonQueryFunction } from "@neondatabase/serverless";

let client: NeonQueryFunction<false, false> | null = null;

/** ビルド時に DATABASE_URL が無くても落ちないよう、最初に使うときに作る。 */
function getClient(): NeonQueryFunction<false, false> {
  if (client) return client;

  const raw = process.env.DATABASE_URL;
  if (!raw) {
    throw new Error(
      "DATABASE_URL が設定されていません。" +
        "ローカルは scripts\\start-local.ps1 が backend\\.env から渡します。" +
        "Vercel は Settings > Environment Variables で設定してください。",
    );
  }
  const url = raw
    .replace(/^postgresql\+psycopg:\/\//, "postgresql://")
    .replace(/^postgres:\/\//, "postgresql://");

  client = neon(url);
  return client;
}

/**
 * ドライバは date / timestamp 列を JS の Date オブジェクトのまま返す。
 * 以前の FastAPI は JSON化の時点で文字列になっていて、画面側の型（types.ts）も
 * すべて string 前提で作られているため、ここで ISO文字列に統一しておく。
 * （Date のまま画面に渡ると React が「オブジェクトを子要素として描画できない」
 * エラーで落ちる）
 */
function normalizeRow<T>(row: T): T {
  if (row === null || typeof row !== "object") return row;
  const out: Record<string, unknown> = { ...(row as Record<string, unknown>) };
  for (const key of Object.keys(out)) {
    const value = out[key];
    if (value instanceof Date) out[key] = value.toISOString();
  }
  return out as T;
}

/**
 * SQLを実行して行の配列を返す。
 *
 * 値は必ず params で渡すこと（文字列連結で組み立てるとSQLインジェクションになる）。
 */
export async function query<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  for (let i = 0; ; i++) {
    try {
      const rows = await getClient().query(text, params);
      return (rows as T[]).map(normalizeRow);
    } catch (e) {
      // 書き出しは何百回も問い合わせるので、1回つながらないだけで公開が止まっていた（2027-01-01 に2回）。
      // つながらなかったときだけ、1・2・4秒待ってやり直す（画面は読むだけなので、くり返しても害はない）
      if (i >= 3 || !/Error connecting to database|fetch failed/i.test(String(e))) throw e;
      await new Promise((r) => setTimeout(r, 1000 * 2 ** i));
    }
  }
}
