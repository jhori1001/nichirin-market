import Link from "next/link";
import { CATEGORIES } from "@/lib/column";
import { mdDate } from "@/lib/columnPosts";
import { SITE } from "@/lib/site";
import { Thumb, postItems } from "@/components/ColumnIndex";

/**
 * パソコンで見たときだけ出す、右の列（2026-12-26〜、ユーザー指示「デスク版だけ見た目変える」「ブログ記事みたいな感じにしたい」）。
 * スマホ・タブレット（1100px 未満）では CSS で隠す。中身は記事のファイルだけから作るので、DB は読まない。
 */
export function BlogSidebar() {
  const posts = postItems().slice(0, 6);
  return (
    <aside className="blog-side" aria-label="サイドバー">
      <section className="blog-side-box blog-side-profile">
        <h2 className="blog-side-title">カドソバについて</h2>
        <p className="blog-side-brand">
          カド<span>ソバ</span>
        </p>
        <p>
          {SITE.game}のカードの値段を、フリマの出品から毎日集計している個人の相場サイトです。
          グラフで値動きを追えるほか、相場の見方やフリマで買うときの注意をコラムにまとめています。
        </p>
        <p className="blog-side-links">
          <Link href="/about">運営者情報</Link>
          <Link href="/column">コラム一覧</Link>
        </p>
      </section>

      {posts.length ? (
        <section className="blog-side-box">
          <h2 className="blog-side-title">新着記事</h2>
          <ul className="blog-side-posts">
            {posts.map((p) => (
              <li key={p.href}>
                <Link href={p.href}>
                  <Thumb item={p} />
                  <span>
                    {p.date ? <time dateTime={p.date}>{mdDate(p.date)}</time> : null}
                    <strong>{p.title}</strong>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <p className="blog-side-more">
            <Link href="/column/archive">記事をすべて見る →</Link>
          </p>
        </section>
      ) : null}

      <section className="blog-side-box">
        <h2 className="blog-side-title">カテゴリー</h2>
        <ul className="blog-side-cats">
          {CATEGORIES.map((c) => (
            <li key={c.key}>
              <Link href="/column">
                <strong>{c.label}</strong>
                <span>{c.lead}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section className="blog-side-box">
        <h2 className="blog-side-title">相場を見る</h2>
        <ul className="blog-side-cats">
          <li>
            <Link href="/ranking">
              <strong>相場ランキング</strong>
              <span>値段の高い順・前日比</span>
            </Link>
          </li>
          <li>
            <Link href="/cards">
              <strong>カード一覧</strong>
              <span>弾・レアリティで絞り込み</span>
            </Link>
          </li>
        </ul>
      </section>
    </aside>
  );
}

/** パソコンのホームの一番上に出す「最新の記事」（スマホでは CSS で隠す） */
export function HomeBlogTop() {
  const [first, ...rest] = postItems();
  if (!first) return null;
  return (
    <section className="home-blog" aria-label="最新の記事">
      <div className="home-blog-head">
        <h2>最新の記事</h2>
        <Link href="/column/archive">すべて見る →</Link>
      </div>
      <div className="home-blog-grid">
        <Link href={first.href} className="home-blog-main">
          <Thumb item={first} big />
          <span className="home-blog-body">
            {first.date ? <time dateTime={first.date}>{mdDate(first.date)}</time> : null}
            <strong>{first.title}</strong>
            {first.description ? <span>{first.description}</span> : null}
          </span>
        </Link>
        <ul className="home-blog-list">
          {rest.slice(0, 4).map((p) => (
            <li key={p.href}>
              <Link href={p.href}>
                <Thumb item={p} />
                <span>
                  {p.date ? <time dateTime={p.date}>{mdDate(p.date)}</time> : null}
                  <strong>{p.title}</strong>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
