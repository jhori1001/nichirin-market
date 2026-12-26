import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CATEGORIES } from "@/lib/column";
import { getPost, getPosts, jaDate, mdDate, postHref, type PostCardRow } from "@/lib/columnPosts";
import { PostBody, PostToc, cardImg } from "@/components/PostBody";
import { SITE } from "@/lib/site";

/** 日付つきのコラム記事（1日1本たまっていく。中身は content/column/<slug>.json） */
export const dynamicParams = false;

export function generateStaticParams() {
  return getPosts().map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const p = getPost((await params).slug);
  if (!p) return {};
  return {
    title: `${p.title}｜${SITE.name}`,
    description: p.description,
    alternates: { canonical: postHref(p) },
    openGraph: { title: p.title, description: p.description, type: "article", publishedTime: p.date },
  };
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const p = getPost((await params).slug);
  if (!p) notFound();
  const cat = CATEGORIES.find((c) => c.key === p.category);
  const all = getPosts();
  const idx = all.findIndex((x) => x.slug === p.slug);
  const newer = idx > 0 ? all[idx - 1] : null;
  const older = idx < all.length - 1 ? all[idx + 1] : null;
  const related = all.filter((x) => x.slug !== p.slug).slice(0, 4);
  // アイキャッチ: 本文の最初のランキングの上から3枚（サイトの自前の画像）
  const firstRows = (p.blocks.find((b) => b.type === "cards") as { rows: PostCardRow[] } | undefined)?.rows ?? [];
  const eye = (p.eye?.length ? p.eye : firstRows).slice(0, 3);
  const ld = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: p.title,
    description: p.description,
    datePublished: p.date,
    dateModified: p.date,
    author: { "@type": "Organization", name: SITE.name },
    publisher: { "@type": "Organization", name: SITE.name },
    mainEntityOfPage: `${SITE.url}${postHref(p)}`,
  };

  return (
    <article className="post">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld) }} />
      <nav className="post-crumb">
        <Link href="/">ホーム</Link>
        <span aria-hidden="true">›</span>
        <Link href="/column">コラム</Link>
        <span aria-hidden="true">›</span>
        <span>{cat?.label ?? "記事"}</span>
      </nav>

      <header className="post-head">
        {eye.length ? (
          <div className="post-eye" aria-hidden="true">
            <span className="post-eye-label">{SITE.game}</span>
            <div className="post-eye-cards">
              {eye.map((r, i) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={r.code} src={cardImg(r.img)} alt="" className={`post-eye-card is-${i + 1}${r.wide ? " is-wide" : ""}`} />
              ))}
            </div>
          </div>
        ) : null}
        <p className="post-cat">
          <span>{p.icon}</span>
          {cat?.label ?? "コラム"}
        </p>
        <h1 className="post-title">{p.title}</h1>
        <p className="post-meta">
          <span>📅 <time dateTime={p.date}>{jaDate(p.date)}</time></span>
          <span>📊 数字は{mdDate(p.asOf)}時点</span>
        </p>
      </header>

      <p className="post-lead">{p.lead}</p>
      <PostToc blocks={p.blocks} />
      <div className="post-body">
        <PostBody blocks={p.blocks} />
      </div>

      <aside className="post-box post-box-note">
        <p className="post-box-title"><span aria-hidden="true">📝</span>この記事の数字について</p>
        <p>
          {mdDate(p.asOf)}時点の、Yahoo!フリマで販売中の出品の平均（状態すべて）です。売る人がつけた値段なので、実際に売れる値段より少し高めに出ることがあります。
          いまの値段は、カード名を押すと見られます（毎晩更新）。
        </p>
      </aside>

      <Link href="/ranking" className="post-banner">
        <span className="post-banner-icon" aria-hidden="true">👑</span>
        <span>
          <small>毎日更新</small>
          相場ランキングを見る
        </span>
        <span aria-hidden="true">→</span>
      </Link>

      {/* この記事について（書いた人・数字の出し方。2026-12-26、AdSense「有用性の低いコンテンツ」対策で全記事に） */}
      <aside className="post-about">
        <p className="post-about-title">この記事について</p>
        <p>
          <strong>書いた人</strong>：カドソバ（個人で運営している、日輪バトルスラッシュのカード相場サイト）。
          毎晩、Yahoo!フリマの出品を集めて、カードごとの相場とグラフを更新しています。
        </p>
        <p>
          <strong>数字の出し方</strong>：記事の値段は、書いた日の「販売中の出品の平均（状態すべて）」です。
          まとめ売り・鑑定品・ほかの弾のカードと見分けられない出品は数えていません。売れた値段そのものではないので、
          目安として見てください。くわしくは<Link href="/guide/how-to-read-prices">相場の見方</Link>と
          <Link href="/about">運営者情報</Link>にまとめています。
        </p>
      </aside>

      {related.length ? (
        <section className="post-related">
          <h2 className="post-related-title">あわせて読みたい</h2>
          <ul>
            {related.map((r) => (
              <li key={r.slug}>
                <Link href={postHref(r)}>
                  <span className="post-related-icon" aria-hidden="true">{r.icon}</span>
                  <span>
                    <strong>{r.title}</strong>
                    <small>{mdDate(r.date)}</small>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <nav className="column-pager">
        {older ? <Link href={postHref(older)}>← 前の記事<span>{older.title}</span></Link> : <span />}
        {newer ? <Link href={postHref(newer)} className="column-pager-next">次の記事 →<span>{newer.title}</span></Link> : <span />}
      </nav>
      <p className="post-more">
        <Link href="/column/archive">過去の記事をすべて見る →</Link>
      </p>
      <p className="post-foot">数字は参考値です。売買の判断はご自身でお願いします。当サイトは非公式のファンサイトです。</p>
    </article>
  );
}
