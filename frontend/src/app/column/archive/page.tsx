import type { Metadata } from "next";
import Link from "next/link";
import { ArticleCard, postItems } from "@/components/ColumnIndex";
import { SITE } from "@/lib/site";

const TITLE = "コラムの記事一覧（日付順）";

export const metadata: Metadata = {
  title: `${TITLE}｜${SITE.name}`,
  description: `${SITE.game}の相場まとめ・アイドル別の値段・新カード情報など、これまでのコラム記事を日付順に並べています。`,
  alternates: { canonical: "/column/archive" },
};

export default function Page() {
  const posts = postItems();
  const months = new Map<string, typeof posts>();
  for (const p of posts) {
    const k = (p.date ?? "").slice(0, 7);
    months.set(k, [...(months.get(k) ?? []), p]);
  }
  return (
    <article className="col-page">
      <nav className="post-crumb">
        <Link href="/">ホーム</Link>
        <span aria-hidden="true">›</span>
        <Link href="/column">コラム</Link>
        <span aria-hidden="true">›</span>
        <span>記事一覧</span>
      </nav>
      <header className="col-hero">
        <p className="col-hero-kicker">{SITE.game}</p>
        <h1>記事一覧</h1>
        <p>これまでの記事を新しい順に並べています（全{posts.length}本）。</p>
      </header>
      {[...months].map(([m, list]) => (
        <section key={m} className="col-section">
          <h2 className="col-h2">
            {Number(m.slice(0, 4))}年{Number(m.slice(5, 7))}月
          </h2>
          <ul className="col-list">
            {list.map((p) => (
              <ArticleCard key={p.href} item={p} />
            ))}
          </ul>
        </section>
      ))}
    </article>
  );
}
