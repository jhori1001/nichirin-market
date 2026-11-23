import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // ホームディレクトリなど上位に別の package-lock.json があると
  // Next がワークスペースルートを誤検出するため、明示しておく
  outputFileTracingRoot: here,
  // カード画像は FastAPI の /storage から直接配信するため next/image は使わない。
  // （公式画像の再配信をやめる判断をしたときに差し替えやすくするため）
  eslint: { ignoreDuringBuilds: true },
  /**
   * 2026-11-23 から Cloudflare Pages に作り置きのファイルだけを置く形（静的書き出し）。
   * Vercel の無料枠（計算時間 月4時間）を超えて止まったため。ページは毎晩 GitHub Actions で全部作る
   * （.github/workflows/deploy-cloudflare.yml）。
   * kadosoba.com/aikatsu 以下は、アイカツ（aikatsu-market）の書き出しを /aikatsu に置いて一緒に出す
   * （以前は rewrites で aikatsu-market.vercel.app へ中継していた）。
   */
  output: "export",
};

export default nextConfig;
