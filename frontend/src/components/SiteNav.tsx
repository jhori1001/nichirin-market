"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** ヘッダーの並び。管理はスマホでは出さない（幅が足りず、日常的にも使わない） */
const NAV: { href: string; label: string; hideOnPhone?: boolean }[] = [
  { href: "/", label: "ホーム" },
  { href: "/cards", label: "カード" },
  { href: "/admin", label: "管理", hideOnPhone: true },
];

export function SiteNav() {
  const pathname = usePathname();

  return (
    <nav className="site-nav">
      {NAV.map((item) => {
        // 「/」は完全一致で見る。前方一致だと全ページで現在地になってしまう
        const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            className={[active ? "active" : "", item.hideOnPhone ? "hide-on-phone" : ""]
              .filter(Boolean)
              .join(" ")}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
