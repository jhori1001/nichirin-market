"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useUrlParams } from "@/lib/useUrlParams";
import { SortSheet, type SortOption } from "@/components/SortSheet";

/** 並び順。使うものだけに絞ってある。
 *  期間ちがいの値動きや件数順は、選択肢が増えるわりに使われないので出さない。 */
const SORTS: SortOption[] = [
  // 新しい弾が先、その中は番号順
  { value: "card_id", label: "新しい弾＋番号順" },
  { value: "price_desc", label: "価格が高い順" },
  { value: "price_asc", label: "価格が安い順" },
  { value: "change_desc", label: "値上がり順" },
  { value: "change_asc", label: "値下がり順" },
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
  // 作り置きのページ（F2）なので、組み立て直後は条件なしで描き、そのあと URL に合わせる
  const params = useUrlParams();
  const [q, setQ] = useState("");
  const urlQ = params.get("q") ?? "";
  useEffect(() => setQ(urlQ), [urlQ]);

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
      </form>

      <SortSheet
        options={SORTS}
        current={params.get("sort") ?? "card_id"}
        onChange={(value) => apply({ sort: value })}
      />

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
