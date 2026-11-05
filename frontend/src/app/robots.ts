import type { MetadataRoute } from "next";
import { SITE } from "@/lib/site";

/**
 * 検索エンジンへの指示。
 *
 * 公開前は全部拒否する（middleware.ts の X-Robots-Tag と二重にしている）。
 * SITE.isPublic を true にすると、通常のサイトとして案内する。
 */
export default function robots(): MetadataRoute.Robots {
  if (!SITE.isPublic) {
    return { rules: [{ userAgent: "*", disallow: "/" }] };
  }
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        // マイリストは端末ごとの中身なので、検索には載せない
        // （/aikatsu/mylist はアイカツのマイリスト。kadosoba.com/aikatsu はアイカツへ中継している）
        disallow: ["/mylist", "/aikatsu/mylist"],
      },
    ],
    // kadosoba.com/aikatsu（アイカツ、2026-11-05 公開）のサイトマップもここで案内する。
    // robots.txt はドメインのいちばん上にしか置けず、ここはカドソバが出しているため
    sitemap: [`${SITE.url}/sitemap.xml`, `${SITE.url}/aikatsu/sitemap.xml`],
  };
}
