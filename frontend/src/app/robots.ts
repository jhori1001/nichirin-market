import type { MetadataRoute } from "next";
import { SITE } from "@/lib/site";
import { AI_BOTS } from "@/lib/aiBots";

// 静的書き出し（2026-11-23〜）では明示が要る
export const dynamic = "force-static";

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
      // AIのロボットには全部お断り（2026-11-16、lib/aiBots.ts。Google は止めない）。
      // 守らないものは middleware で 403 にする
      { userAgent: [...AI_BOTS], disallow: "/" },
    ],
    // kadosoba.com/aikatsu（アイカツ、2026-11-05 公開）のサイトマップもここで案内する。
    // robots.txt はドメインのいちばん上にしか置けず、ここはカドソバが出しているため
    sitemap: [`${SITE.url}/sitemap.xml`, `${SITE.url}/aikatsu/sitemap.xml`],
  };
}
