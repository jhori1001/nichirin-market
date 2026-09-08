"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/**
 * ヘッダーの検索。カード名かカード番号で一覧へ飛ばす。
 *
 * 一覧ページ側の絞り込みと同じ ?q= を使うので、飛んだ先でそのまま
 * レアリティや弾を足して絞り込める。
 */
export function HeaderSearch() {
  const router = useRouter();
  const [q, setQ] = useState("");

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const value = q.trim();
    router.push(value ? `/cards?q=${encodeURIComponent(value)}` : "/cards");
  }

  return (
    <form className="header-search" onSubmit={submit} role="search">
      <span className="header-search-icon" aria-hidden="true">
        🔍
      </span>
      <input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="カード名・番号で検索"
        aria-label="カードを検索"
        enterKeyHint="search"
      />
    </form>
  );
}
