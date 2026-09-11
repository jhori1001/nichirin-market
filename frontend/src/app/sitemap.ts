import type { MetadataRoute } from "next";
import { fetchCards } from "@/lib/api";
import { SITE } from "@/lib/site";
import { PAGES } from "@/lib/site";

/**
 * サイトマップ。カード1枚ずつのページまで検索エンジンに知らせる。
 *
 * カードのページは検索から直接来てほしい入口なので、全部載せる。
 * 相場は毎日変わるので、更新日は今日にしておく。
 */
export const revalidate = 3600;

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
  ];

  // DBに繋がらないときでも固定ページだけは返す（サイトマップ全体を落とさない）
  const res = await fetchCards({ per_page: 200, sort: "card_id" });
  if (!res.ok) return fixed;

  const cards = res.data.items.map((card) => ({
    url: `${SITE.url}/cards/${encodeURIComponent(card.card_id ?? card.konami_image_key)}`,
    lastModified: card.price_date ? new Date(card.price_date) : now,
    changeFrequency: "daily" as const,
    priority: 0.8,
  }));

  return [...fixed, ...cards];
}
