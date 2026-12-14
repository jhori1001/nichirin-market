import Link from "next/link";
import type { ReactNode } from "react";
import { GUIDES, guideBySlug } from "@/lib/guides";
import { SITE } from "@/lib/site";

/** ガイドの見出し部分（パンくず・題名・更新日・リード文） */
export function GuideHead({ slug, lead }: { slug: string; lead: ReactNode }) {
  const g = guideBySlug(slug)!;
  return (
    <>
      <nav className="guide-crumb">
        <Link href="/column">コラム</Link>
        <span aria-hidden="true"> › </span>
        <span>{g.title.split("｜")[0]}</span>
      </nav>
      <h1>
        <span aria-hidden="true">{g.icon} </span>
        {g.title}
      </h1>
      <p className="doc-lead">
        {SITE.game}｜更新 {g.updated.replaceAll("-", "/")}
      </p>
      <p className="guide-lead">{lead}</p>
    </>
  );
}

/** 図や写真と、その説明 */
export function Figure({ children, caption }: { children: ReactNode; caption: ReactNode }) {
  return (
    <figure className="guide-fig">
      <div className="guide-fig-body">{children}</div>
      <figcaption>{caption}</figcaption>
    </figure>
  );
}

/** 注意・ポイントの囲み */
export function Point({ title, children, tone = "info" }: { title: string; children: ReactNode; tone?: "info" | "warn" }) {
  return (
    <aside className={`guide-point guide-point-${tone}`}>
      <strong>{title}</strong>
      <div>{children}</div>
    </aside>
  );
}

/** カードの絵（サイトが自前で配っている画像） */
export function CardPic({ imageKey, alt, width = 150, landscape = false }: { imageKey: string; alt: string; width?: number; landscape?: boolean }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      className="guide-card"
      src={`/img/cards/${imageKey}/front-large.webp`}
      alt={alt}
      width={landscape ? Math.round(width * 1.45) : width}
      height={landscape ? width : Math.round(width * 1.45)}
      loading="lazy"
    />
  );
}

/** ほかのガイドへの案内 */
export function MoreGuides({ current }: { current: string }) {
  return (
    <>
      <h2>ほかのガイド</h2>
      <ul className="guide-more">
        {GUIDES.filter((g) => g.slug !== current).map((g) => (
          <li key={g.slug}>
            <Link href={`/guide/${g.slug}`}>
              <span aria-hidden="true">{g.icon} </span>
              {g.title}
            </Link>
          </li>
        ))}
      </ul>
      <p className="doc-lead">
        数字は参考値です。売買の判断はご自身でお願いします。当サイトは非公式のファンサイトです。
      </p>
    </>
  );
}
