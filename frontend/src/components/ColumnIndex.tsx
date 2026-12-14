import Link from "next/link";
import { ALL_ARTICLES, CATEGORIES, type ColumnCategory } from "@/lib/column";
import { SITE } from "@/lib/site";
import { getPosts, mdDate, postHref } from "@/lib/columnPosts";

/**
 * コラムの記事一覧（/column と、以前の /guide の両方で使う）。
 * 2026-12-13〜 記事と同じ雰囲気のカード型に作り直した（ユーザーがスマホの画面を見せて指摘）。
 * いちばん新しい記事は大きく、ほかはサムネつきの横長カード。サムネは記事のアイキャッチのカードの絵。
 */
export type IndexItem = {
  href: string;
  title: string;
  description?: string;
  icon: string;
  date?: string;
  category: ColumnCategory;
  daily?: boolean;
  thumb: { img: string; wide?: boolean }[];
};

const img = (key: string) => `/img/cards/${encodeURIComponent(key)}/front-thumb.webp`;
const catLabel = (k: ColumnCategory) => CATEGORIES.find((c) => c.key === k)?.label ?? "コラム";

export function Thumb({ item, big = false }: { item: IndexItem; big?: boolean }) {
  const cards = item.thumb.slice(0, big ? 3 : 2);
  return (
    <span className={`col-thumb${big ? " is-big" : ""}`} aria-hidden="true">
      {cards.length ? (
        cards.map((c, i) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={c.img} src={img(c.img)} alt="" loading="lazy" className={`col-thumb-card is-${i + 1}${c.wide ? " is-wide" : ""}${cards.length === 1 ? " is-solo" : ""}`} />
        ))
      ) : (
        <span className="col-thumb-icon">{item.icon}</span>
      )}
    </span>
  );
}

export function ArticleCard({ item, big = false }: { item: IndexItem; big?: boolean }) {
  return (
    <li className={`col-item${big ? " is-big" : ""}`}>
      <Link href={item.href}>
        <Thumb item={item} big={big} />
        <span className="col-item-body">
          <span className="col-item-meta">
            <span className="col-chip">{catLabel(item.category)}</span>
            {item.daily ? <span className="col-chip is-daily">毎日更新</span> : null}
            {item.date ? <time dateTime={item.date}>{mdDate(item.date)}</time> : null}
          </span>
          <strong className="col-item-title">{item.title}</strong>
          {big && item.description ? <span className="col-item-desc">{item.description}</span> : null}
        </span>
      </Link>
    </li>
  );
}

export function postItems(): IndexItem[] {
  return getPosts().map((p) => ({
    href: postHref(p),
    title: p.title,
    description: p.description,
    icon: p.icon,
    date: p.date,
    category: p.category,
    thumb: p.eye ?? [],
  }));
}

export function ColumnIndex() {
  const posts = postItems();
  const fixed: IndexItem[] = ALL_ARTICLES.map((a) => ({ ...a, date: undefined, thumb: (a.thumb ?? []).map((img) => ({ img })) }));
  const [first, ...rest] = posts;
  return (
    <article className="col-page">
      <header className="col-hero">
        <p className="col-hero-kicker">{SITE.game}</p>
        <h1>コラム</h1>
        <p>カード相場のまとめ・キャラクター別の値段・新弾の情報・はじめての人向けの読み物。毎日1本ずつ増えていきます。</p>
      </header>

      {first ? (
        <section className="col-section">
          <h2 className="col-h2">新着記事</h2>
          <ul className="col-list">
            <ArticleCard item={first} big />
            {rest.slice(0, 5).map((p) => (
              <ArticleCard key={p.href} item={p} />
            ))}
          </ul>
          <p className="col-more">
            <Link href="/column/archive">過去の記事をすべて見る →</Link>
          </p>
        </section>
      ) : null}

      {CATEGORIES.map((c) => {
        const list = [...fixed.filter((a) => a.category === c.key), ...posts.filter((p) => p.category === c.key).slice(0, 5)];
        if (list.length === 0) return null;
        return (
          <section key={c.key} className="col-section">
            <h2 className="col-h2">{c.label}</h2>
            <p className="col-lead">{c.lead}</p>
            <ul className="col-list">
              {list.map((a) => (
                <ArticleCard key={a.href} item={a} />
              ))}
            </ul>
          </section>
        );
      })}
      <p className="col-more">
        <Link href="/cards">全カードの相場を見る →</Link>
      </p>
    </article>
  );
}
