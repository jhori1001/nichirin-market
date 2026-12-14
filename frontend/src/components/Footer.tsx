import Link from "next/link";
import { PAGES, SITE } from "@/lib/site";

/**
 * 全ページ共通のフッター。
 *
 * 広告を載せる以上、次の3つは常に見える場所に必要になる。
 *   - 公式ではないという明示（商標の誤認を避ける）
 *   - 権利者の表記
  *   - 運営者情報・利用規約・プライバシーポリシーへの導線
 */
export function Footer() {
  return (
    <footer className="site-footer">
      <div className="footer-inner">
        <nav className="footer-nav">
          {PAGES.map((page) => (
            <Link key={page.href} href={page.href}>
              {page.label}
            </Link>
          ))}
        </nav>

        {/* コラムへの入口（2026-12-14〜、アイカツと同じく姉妹サイトの枠の上に同じ見た目で） */}
        <p className="footer-sister">
          <Link href="/column">鬼滅の刃 日輪バトルスラッシュ コラム（相場まとめ・毎日更新）</Link>
        </p>

        {/* 姉妹サイト。同じ kadosoba.com の中（next.config.mjs の rewrites でアイカツへ中継）。
            このサイトの道ではないので next/link ではなく <a> にする */}
        <p className="footer-sister">
          <a href="/aikatsu">アイカツ！アンコールの相場</a>
        </p>

        <p className="footer-note">
          当サイトは個人が運営する非公式のファンサイトです。
          株式会社集英社、株式会社コナミデジタルエンタテインメント、
          その他の権利者とは一切関係ありません。
        </p>

        <p className="footer-rights">
          {SITE.rights.map((line) => (
            <span key={line}>{line}</span>
          ))}
        </p>

        <p className="footer-copy">
          © {new Date().getFullYear()} {SITE.name}
        </p>
      </div>
    </footer>
  );
}
