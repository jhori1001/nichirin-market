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
        disallow: ["/mylist"],
      },
    ],
    sitemap: `${SITE.url}/sitemap.xml`,
  };
}
