import type { MetadataRoute } from "next";

// 限定公開のサイトなので、検索エンジンには載せない。
// middleware.ts の X-Robots-Tag と合わせて二重にしている。
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", disallow: "/" }],
  };
}
