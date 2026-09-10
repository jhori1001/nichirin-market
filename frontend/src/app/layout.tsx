import type { Metadata, Viewport } from "next";
import Link from "next/link";
import "./globals.css";
import { Footer } from "@/components/Footer";
import { HeaderSearch } from "@/components/HeaderSearch";
import { SITE } from "@/lib/site";

const DESCRIPTION =
  "『鬼滅の刃 日輪バトルスラッシュ』のカード相場。出品価格ではなく実際に売れた価格を毎日記録し、"
  + "カード別の値動きをグラフで確認できます。何件の取引をもとにした数字かも表示しています。";

export const metadata: Metadata = {
  // OGPやcanonicalの相対パスを絶対URLに直すための土台
  metadataBase: new URL(SITE.url),
  title: {
    default: `${SITE.name}｜${SITE.tagline}`,
    template: `%s`,
  },
  description: DESCRIPTION,
  // 公開の準備が済むまでは検索結果に出さない（robots.ts と二重にしている）
  robots: SITE.isPublic ? undefined : { index: false, follow: false },
  openGraph: {
    type: "website",
    siteName: SITE.name,
    locale: "ja_JP",
    url: SITE.url,
    title: `${SITE.name}｜${SITE.tagline}`,
    description: DESCRIPTION,
    images: [{ url: "/hero.jpg", width: 1600, height: 900, alt: SITE.name }],
  },
  twitter: {
    card: "summary_large_image",
    title: `${SITE.name}｜${SITE.tagline}`,
    description: DESCRIPTION,
    images: ["/hero.jpg"],
  },
  appleWebApp: {
    capable: true,
    title: SITE.name,
    statusBarStyle: "default",
  },
  formatDetection: { telephone: false },
};

// スマホで表示したときにアプリらしく見えるようにする設定
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
  themeColor: "#ffffff",
};

/** ヘッダーの並び。管理はスマホでは出さない（幅が足りず、日常的にも使わない） */
const NAV: { href: string; label: string; hideOnPhone?: boolean }[] = [
  { href: "/", label: "ホーム" },
  { href: "/cards", label: "カード" },
  { href: "/admin", label: "管理", hideOnPhone: true },
];

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ja">
      <body>
        <header className="site-header">
          <div className="site-header-inner">
            <Link href="/" className="brand">
              カド<span>ソバ</span>
            </Link>
            <nav className="site-nav">
              {NAV.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className={item.hideOnPhone ? "hide-on-phone" : undefined}
                >
                  {item.label}
                </Link>
              ))}
            </nav>

            {/* 検索は右端。どのページからでもカードを探せるように */}
            <HeaderSearch />
          </div>
        </header>

        <main>{children}</main>

        <Footer />
      </body>
    </html>
  );
}
