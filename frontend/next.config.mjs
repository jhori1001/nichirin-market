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
   * kadosoba.com/aikatsu 以下は、アイカツ（jhori1001/aikatsu-market）のサイトへ回す
   * （2026-11-05、ユーザー指示「kadosoba/aikatsu って感じにしたい」）。
   * アイカツ側は basePath=/aikatsu で aikatsu-market.vercel.app/aikatsu/〜 に出しているので、
   * 道はそのまま渡す。見た目のアドレスは kadosoba.com/aikatsu/〜 のまま（転送ではなく中継）。
   * このサイト（カドソバ）のページには影響しない（/aikatsu という道は使っていない）。
   */
  async rewrites() {
    return [
      { source: "/aikatsu", destination: "https://aikatsu-market.vercel.app/aikatsu" },
      { source: "/aikatsu/:path*", destination: "https://aikatsu-market.vercel.app/aikatsu/:path*" },
    ];
  },
};

export default nextConfig;
