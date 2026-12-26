"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useMyList } from "@/lib/mylist";

/**
 * スマホの下に固定する小さなタブ（2026-12-26、ユーザー指示「上側にホームとか置くんじゃなくて下側に」
 * 「なるべく小さく邪魔にならないサイズで」）。819px 以下だけ出し、そのときはヘッダーの文字のリンクを隠す。
 */
const ICON = {
  home: <path d="M4 10.5 12 4l8 6.5V20h-5.5v-5.5h-5V20H4z" />,
  cards: (
    <>
      <rect x="4" y="5" width="10" height="14" rx="1.5" />
      <path d="M17 7.5l2.6.7a1 1 0 0 1 .7 1.2l-2.6 9.6a1 1 0 0 1-1.2.7L14 19" />
    </>
  ),
  rank: <path d="M4 19h16M7 19v-5M12 19V8M17 19v-8" />,
  column: (
    <>
      <rect x="5" y="4" width="14" height="16" rx="1.5" />
      <path d="M8.5 8.5h7M8.5 12h7M8.5 15.5h4" />
    </>
  ),
  heart: <path d="M12 19.5s-7-4.3-7-9.3A3.9 3.9 0 0 1 12 8a3.9 3.9 0 0 1 7 2.2c0 5-7 9.3-7 9.3z" />,
};

const TABS: { href: string; label: string; icon: keyof typeof ICON }[] = [
  { href: "/", label: "ホーム", icon: "home" },
  { href: "/cards", label: "カード", icon: "cards" },
  { href: "/ranking", label: "ランキング", icon: "rank" },
  { href: "/column", label: "コラム", icon: "column" },
  { href: "/mylist", label: "マイリスト", icon: "heart" },
];

export function BottomNav() {
  const path = usePathname() || "/";
  const { items, ready } = useMyList();
  const kinds = Object.keys(items).length;
  return (
    <nav className="bottom-nav" aria-label="メニュー">
      {TABS.map((t) => {
        const on = t.href === "/" ? path === "/" : path === t.href || path.startsWith(`${t.href}/`);
        return (
          <Link key={t.href} href={t.href} className={on ? "is-on" : undefined} aria-current={on ? "page" : undefined}>
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              {ICON[t.icon]}
            </svg>
            <span>{t.label}</span>
            {t.icon === "heart" && ready && kinds > 0 ? <em className="bottom-nav-count">{kinds}</em> : null}
          </Link>
        );
      })}
    </nav>
  );
}
