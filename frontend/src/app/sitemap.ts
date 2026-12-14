import type { MetadataRoute } from "next";
import { fetchAllCards } from "@/lib/api";
import { SITE } from "@/lib/site";
import { PAGES, indexableCard } from "@/lib/site";
import { GUIDES } from "@/lib/guides";
import { getPosts, postHref } from "@/lib/columnPosts";

// 静的書き出し（2026-11-23〜）では明示が要る
export const dynamic = "force-static";

/**
 * サイトマップ。カード1枚ずつのページまで検索エンジンに知らせる。
 *
 * カードのページは検索から直接来てほしい入口なので、全部載せる。
 * 相場は毎日変わるので、更新日は今日にしておく。
 */
// ページと同じく、毎日の更新のあとに /api/revalidate が作り直す（それまでは作り置き）
export const revalidate = false;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();

  const fixed: MetadataRoute.Sitemap = [
    { url: SITE.url, lastModified: now, changeFrequency: "daily", priority: 1 },
    { url: `${SITE.url}/cards`, lastModified: now, changeFrequency: "daily", priority: 0.9 },
    { url: `${SITE.url}/ranking`, lastModified: now, changeFrequency: "daily", priority: 0.9 },
    ...PAGES.map((page) => ({
      url: `${SITE.url}${page.href}`,
      lastModified: now,
      changeFrequency: "yearly" as const,
      priority: 0.3,
    })),
    // 日付つきのコラム記事（2026-12-14〜、1日1本たまっていく）と、その一覧
    { url: `${SITE.url}/column/archive`, lastModified: now, changeFrequency: "daily" as const, priority: 0.5 },
    ...getPosts().map((p) => ({
      url: `${SITE.url}${postHref(p)}`,
      lastModified: new Date(p.date),
      changeFrequency: "monthly" as const,
      priority: 0.7,
    })),
    // ガイド（読み物。2026-11-26〜）
    ...GUIDES.map((g) => ({
      url: `${SITE.url}/guide/${g.slug}`,
      lastModified: new Date(g.updated),
      changeFrequency: "weekly" as const,
      priority: 0.7,
    })),
  ];

  // DBに繋がらないときでも固定ページだけは返す（サイトマップ全体を落とさない）
  const res = await fetchAllCards({ sort: "card_id" });
  if (!res.ok) return fixed;

  // 審査中（REVIEW_MODE）は、フリマの相場が無いカードを載せない
  const cards = res.data.filter(indexableCard).map((card) => ({
    url: `${SITE.url}/cards/${encodeURIComponent(card.card_id ?? card.konami_image_key)}`,
    lastModified: card.price_date ? new Date(card.price_date) : now,
    changeFrequency: "daily" as const,
    priority: 0.8,
  }));

  return [...fixed, ...cards];
}
