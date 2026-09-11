import type { Metadata, Viewport } from "next";
import Link from "next/link";
import "./globals.css";
import { Footer } from "@/components/Footer";
import { HeaderSearch } from "@/components/HeaderSearch";
import { MyListLink } from "@/components/MyListLink";
import { SITE } from "@/lib/site";

const DESCRIPTION =
  `『${SITE.game}』（${SITE.gameShort}）のカード相場。出品価格ではなく実際に売れた価格を毎日記録し、`
  + "カード別の値動きをグラフで確認できます。何件の取引をもとにした数字かも表示しています。";

/**
 * 題名の先頭はゲームの正式名称にする。
 *
 * 検索する人は「カドソバ」を知らない。知られていない屋号を先頭に置くと、
 * 検索結果に出ても何のページか分からず開いてもらえない。
 */
const TITLE = `${SITE.game} カード相場・価格推移｜${SITE.name}`;

export const metadata: Metadata = {
  // OGPやcanonicalの相対パスを絶対URLに直すための土台
  metadataBase: new URL(SITE.url),
  title: {
    default: TITLE,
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
    title: TITLE,
    description: DESCRIPTION,
    images: [{ url: "/hero.jpg", width: 1600, height: 900, alt: SITE.name }],
  },
  twitter: {
    card: "summary_large_image",
    title: TITLE,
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
        {/* サイトそのものの説明。検索結果に出す名前をこちらで決めてもらう。
            相場は「当サイトが売っている値段」ではないので、
            商品や在庫の構造化データ（Product/Offer）は入れない。 */}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@type": "WebSite",
              name: SITE.name,
              alternateName: `${SITE.game} カード相場`,
              url: SITE.url,
              inLanguage: "ja",
              description: DESCRIPTION,
              potentialAction: {
                "@type": "SearchAction",
                target: {
                  "@type": "EntryPoint",
                  urlTemplate: `${SITE.url}/cards?q={search_term_string}`,
                },
                "query-input": "required name=search_term_string",
              },
            }),
          }}
        />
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
              {/* 登録した数を出すので、ここだけブラウザ側で描く */}
              <MyListLink />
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
