import type { Metadata } from "next";
import Link from "next/link";
import { GUIDES } from "@/lib/guides";
import { SITE } from "@/lib/site";

export const dynamic = "force-static";

export const metadata: Metadata = {
  title: `ガイド｜${SITE.game}の相場の見方・買い方・保管`,
  description: `${SITE.game}（${SITE.gameShort}）のカードを集めるプレイヤー向けに、相場の見方・フリマで買うときの注意・レアリティ・保管のコツをまとめたガイドです。`,
  alternates: { canonical: "/guide" },
};

export default function GuideIndex() {
  return (
    <article className="doc">
      <h1>ガイド</h1>
      <p className="guide-lead">
        {SITE.game}のカードを集めるプレイヤー向けに、このサイトの数字の読み方や、
        フリマで買うとき・保管するときに気をつけたいことをまとめています。
        欲しいカードを、無理のない値段で、きれいな状態で手に入れるための読み物です。
      </p>
      <ul className="guide-list">
        {GUIDES.map((g) => (
          <li key={g.slug}>
            <Link href={`/guide/${g.slug}`}>
              <span className="guide-list-icon" aria-hidden="true">{g.icon}</span>
              <span className="guide-list-body">
                <strong>{g.title}</strong>
                <span>{g.description}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </article>
  );
}
