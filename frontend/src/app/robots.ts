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
        // 管理画面は中身を見せる意味がないので載せない
        disallow: ["/admin", "/mylist"],
      },
    ],
    sitemap: `${SITE.url}/sitemap.xml`,
  };
}
