// FastAPI への薄いラッパ。
//
// サーバコンポーネントからは docker ネットワーク内の http://api:8000 を叩き、
// ブラウザに出す画像URLだけは http://localhost:8000 を使う（2つ必要な理由）。

export const SERVER_BASE = process.env.API_BASE_URL ?? "http://localhost:8000";
export const PUBLIC_BASE = process.env.NEXT_PUBLIC_API_BASE ?? "http://localhost:8000";

// ok を持たせているのは、TypeScript が error の真偽だけでは絞り込めないため
// （空文字も string なので data の null を除外できない）。
export type ApiResult<T> =
  | { ok: true; data: T; error: null }
  | { ok: false; data: null; error: string };

/** APIが落ちていてもページ全体が500にならないよう、必ず結果オブジェクトで返す。 */
export async function apiGet<T>(path: string): Promise<ApiResult<T>> {
  const url = `${SERVER_BASE}${path}`;
  try {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) {
      const body = await res.text();
      return { ok: false, data: null, error: `HTTP ${res.status} ${url}\n${body.slice(0, 300)}` };
    }
    return { ok: true, data: (await res.json()) as T, error: null };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return { ok: false, data: null, error: `APIに接続できません (${url})\n${message}` };
  }
}

/** cards.image_front_path ("cards/xxx_front.webp") をブラウザから見えるURLにする。 */
export function imageUrl(path: string | null, fallback: string | null): string | null {
  if (path) return `${PUBLIC_BASE}/storage/${path}`;
  return fallback;
}

export function buildQuery(params: Record<string, string | number | boolean | undefined | null>) {
  const sp = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    sp.set(key, String(value));
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : "";
}
