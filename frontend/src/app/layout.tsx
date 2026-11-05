import type { Metadata, Viewport } from "next";
import Link from "next/link";
import Script from "next/script";
import "./globals.css";
import { Footer } from "@/components/Footer";
import { HeaderSearch } from "@/components/HeaderSearch";
import { MyListLink } from "@/components/MyListLink";
import { SITE } from "@/lib/site";

const DESCRIPTION =
  `『${SITE.game}』（${SITE.gameShort}）の最新相場情報。高騰・下落ランキング、`
  + "取引件数などをリアルタイムで確認できます。";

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
    images: [{ url: "/og.jpg", width: 1536, height: 1024, alt: SITE.name }],
  },
  twitter: {
    card: "summary_large_image",
    title: TITLE,
    description: DESCRIPTION,
    images: ["/og.jpg"],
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

/** ヘッダーの並び。管理はスマホでは出さない（幅が足りず、日常的にも使わない）。
 *  ホームへは左上のロゴから戻れるので、ボタンは置かない */
const NAV: { href: string; label: string; hideOnPhone?: boolean }[] = [
  { href: "/cards", label: "カード" },
];

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ja">
      <body>
        {/* Googleアナリティクス4。IDが無いうちは何も読み込まない
            （SITE.mercariAffiliateId と同じ、空なら出さないパターン） */}
        {SITE.gaMeasurementId ? (
          <>
            <Script
              src={`https://www.googletagmanager.com/gtag/js?id=${SITE.gaMeasurementId}`}
              strategy="afterInteractive"
            />
            <Script id="ga-init" strategy="afterInteractive">
              {`
                window.dataLayer = window.dataLayer || [];
                function gtag(){dataLayer.push(arguments);}
                gtag('js', new Date());
                gtag('config', '${SITE.gaMeasurementId}');
              `}
            </Script>
          </>
        ) : null}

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

        <main>
          {/* 姉妹サイトへの細い帯（ヘッダーとページの間）。同じ kadosoba.com の中（next.config.mjs の rewrites でアイカツへ中継）。このサイトの道ではないので <a> */}
          <div className="sister-bar">
            <a href="/aikatsu" aria-label="アイカツ！アンコールの相場はこちら">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/sister/aikatsu-banner-800.webp"
                srcSet="/sister/aikatsu-banner-800.webp 800w, /sister/aikatsu-banner-1600.webp 1600w"
                sizes="(min-width: 560px) 440px, 100vw"
                width={1600}
                height={400}
                alt="アイカツ！アンコールの相場はこちら"
                decoding="async"
              />
            </a>
          </div>
          {children}
        </main>

        <Footer />
      </body>
    </html>
  );
}
