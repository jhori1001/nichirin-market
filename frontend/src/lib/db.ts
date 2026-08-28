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
 * SQLを実行して行の配列を返す。
 *
 * 値は必ず params で渡すこと（文字列連結で組み立てるとSQLインジェクションになる）。
 */
export async function query<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  const rows = await getClient().query(text, params);
  return rows as T[];
}
