"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";

const SORTS: [string, string][] = [
  ["card_id", "カードID順"],
  ["price_desc", "相場が高い順"],
  ["price_asc", "相場が安い順"],
  ["change_desc", "値上がり順"],
  ["change_asc", "値下がり順"],
  ["recent", "新着順"],
];

type Chip = { key: string; value: string; label: string };

/** スマホで押しやすいよう、絞り込みは横スクロールのチップにしている。 */
export function CardFilters({
  rarityOptions,
  seriesOptions = [],
}: {
  rarityOptions: string[];
  seriesOptions?: string[];
}) {
  const router = useRouter();
  const params = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? "");

  function apply(next: Record<string, string>) {
    const sp = new URLSearchParams(params.toString());
    for (const [key, value] of Object.entries(next)) {
      if (value) sp.set(key, value);
      else sp.delete(key);
    }
    sp.delete("page"); // 条件を変えたら1ページ目へ
    const qs = sp.toString();
    router.push(qs ? `/cards?${qs}` : "/cards");
  }

  const chips: Chip[] = [
    // 弾は2弾以降が出たときに自動で増える（DBにある値をそのまま出す）
    ...seriesOptions.map((v) => ({ key: "series", value: v, label: v })),
    ...rarityOptions.map((r) => ({ key: "rarity", value: r, label: r })),
    { key: "card_type", value: "battle", label: "バトル" },
    { key: "card_type", value: "support", label: "サポート" },
    { key: "is_parallel", value: "true", label: "パラレル" },
  ];

  const hasFilter = chips.some((c) => params.get(c.key) === c.value) || Boolean(params.get("q"));

  return (
    <div className="toolbar">
      <form
        className="search-row"
        onSubmit={(e) => {
          e.preventDefault();
          apply({ q });
        }}
      >
        <input
          type="search"
          placeholder="カード名 / カードID"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          enterKeyHint="search"
        />
        <select
          value={params.get("sort") ?? "card_id"}
          onChange={(e) => apply({ sort: e.target.value })}
          style={{ width: "auto", flex: "0 0 auto", maxWidth: 150 }}
          aria-label="並び替え"
        >
          {SORTS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </form>

      <div className="chip-scroll">
        <button
          type="button"
          className={`chip ${hasFilter ? "" : "active"}`}
          onClick={() => router.push(`/cards?sort=${params.get("sort") ?? "card_id"}`)}
        >
          すべて
        </button>
        {chips.map((chip) => {
          const active = params.get(chip.key) === chip.value;
          return (
            <button
              key={`${chip.key}:${chip.value}`}
              type="button"
              className={`chip ${active ? "active" : ""}`}
              onClick={() => apply({ [chip.key]: active ? "" : chip.value })}
            >
              {chip.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
