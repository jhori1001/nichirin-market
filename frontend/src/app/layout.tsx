import type { Metadata, Viewport } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "日輪バトルスラッシュ カード相場",
  description: "鬼滅の刃 日輪バトルスラッシュのカード相場と価格推移",
  appleWebApp: {
    capable: true,
    title: "カード相場",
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
              日輪バトルスラッシュ <span>カード相場</span>
            </Link>
            <nav className="nav-desktop">
              {TABS.map((tab) => (
                <Link key={tab.href} href={tab.href}>
                  {tab.label}
                </Link>
              ))}
            </nav>
          </div>
        </header>

        <main>{children}</main>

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
