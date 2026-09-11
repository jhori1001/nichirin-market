"use client";

import Link from "next/link";
import { useMyList } from "@/lib/mylist";

/**
 * ヘッダーのマイリストへの導線。
 *
 * 登録した種類の数を添える。数はブラウザの中を読まないと分からないので、
 * サーバーで描いたときは数を出さない（出すと描き直しでずれる）。
 */
export function MyListLink() {
  const { items, ready } = useMyList();
  const kinds = Object.keys(items).length;

  return (
    <Link href="/mylist" className="mylist-link">
      マイリスト
      {ready && kinds > 0 ? <span className="mylist-count">{kinds}</span> : null}
    </Link>
  );
}
