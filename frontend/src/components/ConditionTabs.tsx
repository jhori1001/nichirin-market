"use client";

import Link from "next/link";

/**
 * 状態（完美品／美品／傷あり／すべて）の切り替え。
 *
 * 状態を変えると価格・出品一覧・内訳まで変わるので、ここはサーバーで作り直す。
 * ただし href はサーバーで作られるため、そのあとに期間タブ（PriceSection）を
 * 押して ?range= が書き換わっていると、古い期間を持ったまま遷移してしまう。
 * クリック時に「今のURL」の期間を読み直して引き継ぐ。
 *
 * JSが無くても href だけで動くようにしてある。
 */
export function ConditionTabs({
  cardId,
  range,
  options,
  current,
}: {
  cardId: string;
  range: string;
  options: [string, string][];
  current: string;
}) {
  function hrefFor(condition: string, rangeValue: string): string {
    const q = new URLSearchParams({ range: rangeValue, condition });
    return `/cards/${encodeURIComponent(cardId)}?${q.toString()}`;
  }

  function keepCurrentRange(event: React.MouseEvent<HTMLAnchorElement>, condition: string) {
    // 修飾キー付き（新しいタブで開く等）はブラウザに任せる
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

    const live = new URL(window.location.href).searchParams.get("range");
    if (!live || live === range) return;

    event.preventDefault();
    window.location.assign(hrefFor(condition, live));
  }

  return (
    <div className="segmented" style={{ marginBottom: 12 }}>
      {options.map(([value, label]) => (
        <Link
          key={value}
          href={hrefFor(value, range)}
          className={value === current ? "active" : ""}
          onClick={(e) => keepCurrentRange(e, value)}
        >
          {label}
        </Link>
      ))}
    </div>
  );
}
