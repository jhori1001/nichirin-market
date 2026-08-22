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
};

export default nextConfig;
