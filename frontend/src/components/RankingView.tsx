"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { CardSummary, PricePoint, ShopPricePoint } from "@/lib/types";
import { BigTile } from "@/components/BigTile";

/**
 * ランキングの中身（タブの切り替え）。
 *
 * 2026-11-04 から、ページは毎日の更新のあとに1回だけ作る形にした（DBを起こさない
 * ため）。タブ（?type=battle など）ごとにサーバーで作り直す代わりに、相場の付いた
 * カードを全部受け取っておき、ここでタブに合わせて絞る。
 */

export const TABS = [
  { key: "all", label: "すべて", href: "/ranking" },
  { key: "battle", label: "バトル", href: "/ranking?type=battle" },
  { key: "support", label: "サポート", href: "/ranking?type=support" },
] as const;

type TabKey = (typeof TABS)[number]["key"];

/** グラフを1枚ずつ描くので、際限なく並べない */
const MAX = 40;

function pickType(value: string | null | undefined): TabKey {
  const hit = TABS.find((t) => t.key === value);
  return hit ? hit.key : "all";
}

export function RankingFromUrl(props: RankingProps) {
  const params = useSearchParams();
  return <RankingView {...props} type={params.get("type")} />;
}

type RankingProps = {
  /** 相場の付いたカード全部（高い順） */
  cards: CardSummary[];
  histories: Record<number, PricePoint[]>;
  shopHistories: Record<number, ShopPricePoint[]>;
};

export function RankingView({ cards, histories, shopHistories, type }: RankingProps & { type?: string | null }) {
  const tab = pickType(type);
  const shown = cards.filter((c) => tab === "all" || c.card_type === tab).slice(0, MAX);

  return (
    <>
      <nav className="rank-tabs">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={t.href}
            className={`rank-tab ${t.key === tab ? "current" : ""}`}
            aria-current={t.key === tab ? "page" : undefined}
          >
            {t.label}
          </Link>
        ))}
      </nav>

      {shown.length === 0 ? (
        <div className="empty">価格データがまだありません。</div>
      ) : (
        <div className="big-grid">
          {shown.map((card, i) => (
            <div key={card.id} className="big-grid-item">
              <span className={`big-grid-no ${i < 3 ? `medal-${i + 1}` : ""}`}>{i + 1}</span>
              <BigTile card={card} points={histories[card.id]} shopPoints={shopHistories[card.id]} />
            </div>
          ))}
        </div>
      )}
    </>
  );
}
