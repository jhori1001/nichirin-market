import fs from "node:fs";
import path from "node:path";
import type { ColumnCategory } from "@/lib/column";

/**
 * 日付つきのコラム記事（2026-12-11〜、ユーザー指示「1個の記事を更新するんじゃなくて、記事自体は増やしていって」
 * 「一日1記事がいい」「SEO上位を常にリサーチして」）。
 *
 * 記事は frontend/content/column/<slug>.json に1本1ファイルで置く（毎日の予約実行で Claude が書く。手順は docs/07_column.md）。
 * 数字は記事を書いた日に公開サイトから読んで、ファイルに固めてある。書き出しでは DB を読まない（Neon を増やさない）。
 * サーバー側（書き出しのとき）だけで読む。画面の部品（"use client"）から import しないこと。
 */

/** 記事の中の表に出すカード1枚（書いた日の数字） */
export type PostCardRow = {
  /** カードのページのアドレス（/cards/<code>。番号、無ければ画像のキー） */
  code: string;
  /** カードの絵（サイトが自前で配っている /img/cards/<img>/…） */
  img: string;
  name: string;
  idol?: string | null;
  rarity: string;
  parallel?: boolean;
  wide?: boolean;
  /** 販売中の平均（円） */
  price?: number | null;
  /** 販売中の件数 */
  count?: number | null;
  /** 右の列の中身（「+1,200円」「30日の最高から-18%」など）。up / down で色をつける */
  note?: string;
  tone?: "up" | "down";
};

export type PostBlock =
  | { type: "h2"; text: string }
  | { type: "h3"; text: string }
  | { type: "p"; text: string }
  | { type: "ul"; items: string[] }
  | { type: "ol"; items: string[] }
  | { type: "cards"; rows: PostCardRow[]; noteLabel?: string; caption?: string }
  | { type: "table"; head: string[]; rows: string[][]; caption?: string }
  | { type: "point"; title: string; text: string; tone?: "info" | "warn" }
  /** 値動きのグラフ（2026-12-12〜）。points は [日付, 円]。線は2本まで（1本目がピンク、2本目が紫） */
  | { type: "chart"; title: string; series: { label: string; points: [string, number][] }[]; caption?: string };

export type ColumnPost = {
  slug: string;
  /** 記事の日付（公開する日） */
  date: string;
  /** 数字の日付（最新のデータの日） */
  asOf: string;
  category: ColumnCategory;
  icon: string;
  title: string;
  description: string;
  /** 狙った検索の言葉（画面には出さない。記録用） */
  keywords?: string[];
  lead: string;
  /**
   * アイキャッチに出すカード（1〜3枚。公式コード）。2026-12-12〜 必ず入れる（ユーザー指示「アイキャッチ画像は今後絶対入れたい」）。
   * 書いていない古い記事は、本文の最初のランキングの上から3枚を使う
   */
  eye?: { code: string; img: string; wide?: boolean }[];
  blocks: PostBlock[];
};

const DIR = path.join(process.cwd(), "content", "column");

let cache: ColumnPost[] | null = null;

/** 全記事（新しい順） */
export function getPosts(): ColumnPost[] {
  if (cache) return cache;
  const files = fs.existsSync(DIR) ? fs.readdirSync(DIR).filter((f) => f.endsWith(".json")) : [];
  cache = files
    .map((f) => JSON.parse(fs.readFileSync(path.join(DIR, f), "utf-8")) as ColumnPost)
    .sort((a, b) => (a.date === b.date ? b.slug.localeCompare(a.slug) : b.date.localeCompare(a.date)));
  return cache;
}

export function getPost(slug: string): ColumnPost | undefined {
  return getPosts().find((p) => p.slug === slug);
}

export const postHref = (p: ColumnPost) => `/column/${p.slug}`;

/** 「2026-12-11」→「2026年12月11日」 */
export const jaDate = (d: string) => `${Number(d.slice(0, 4))}年${Number(d.slice(5, 7))}月${Number(d.slice(8, 10))}日`;
/** 「2026-12-11」→「12月11日」 */
export const mdDate = (d: string) => `${Number(d.slice(5, 7))}月${Number(d.slice(8, 10))}日`;
