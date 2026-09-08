import type { Metadata, Viewport } from "next";
import Link from "next/link";
import "./globals.css";
import { Footer } from "@/components/Footer";
import { HeaderSearch } from "@/components/HeaderSearch";
import { SITE } from "@/lib/site";

export const metadata: Metadata = {
  title: {
    default: `${SITE.name}｜${SITE.tagline}`,
    template: `%s`,
  },
  description:
    "カードの取引価格を毎日記録し、値動きをグラフで確認できます。何件の取引をもとにした数字かも表示しています。",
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

const TABS: { href: string; icon: string; label: string }[] = [
  { href: "/", icon: "🏠", label: "ホーム" },
  { href: "/cards", icon: "🃏", label: "カード" },
  { href: "/admin", icon: "⚙️", label: "管理" },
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
            <nav className="nav-desktop">
              {TABS.map((tab) => (
                <Link key={tab.href} href={tab.href}>
                  {tab.label}
                </Link>
              ))}
            </nav>

            {/* 検索は右端。どのページからでもカードを探せるように */}
            <HeaderSearch />
          </div>
        </header>

        <main>{children}</main>

        <Footer />

        {/* スマホ用の下部タブ。PCでは非表示 */}
        <nav className="tabbar">
          {TABS.map((tab) => (
            <Link key={tab.href} href={tab.href}>
              <span className="tab-icon">{tab.icon}</span>
              <span>{tab.label}</span>
            </Link>
          ))}
        </nav>
      </body>
    </html>
  );
}
