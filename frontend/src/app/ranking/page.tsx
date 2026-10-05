import type { Metadata } from "next";
import Link from "next/link";
import { fetchCards, fetchMiniHistories, fetchMiniShopHistories } from "@/lib/api";
import { effectivePrice } from "@/lib/effectivePrice";
import { SITE } from "@/lib/site";
import { BigTile } from "@/components/BigTile";
import { ErrorBox } from "@/components/ErrorBox";

export const dynamic = "force-dynamic";

/**
 * ランキングのページ。
 *
 * ホームの「総合カードランキング」を押した先。ホームと同じ、
 * カードの絵・相場・グラフが1枚に収まったタイルをそのまま並べる。
 * 一覧（/cards）に飛ばすと絵と値段だけになってグラフが消えてしまい、
 * 押す前と押したあとで見えるものが変わってしまう。
 */

const TABS = [
  { key: "all", label: "すべて", href: "/ranking" },
  { key: "battle", label: "バトル", href: "/ranking?type=battle" },
  { key: "support", label: "サポート", href: "/ranking?type=support" },
] as const;

type TabKey = (typeof TABS)[number]["key"];

/** グラフを1枚ずつ描くので、際限なく並べない。相場が付いた枚数より多めに取る */
const MAX = 40;

const TYPE_LABEL: Record<TabKey, string> = {
  all: "総合",
  battle: "バトル",
  support: "サポート",
};

type SearchParams = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

function pickType(value: string): TabKey {
  const hit = TABS.find((t) => t.key === value);
  return hit ? hit.key : "all";
}

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}): Promise<Metadata> {
  const type = pickType(first((await searchParams).type));
  const label = TYPE_LABEL[type];
  return {
    title: `カードランキング（${label}）｜${SITE.game}の相場・価格推移｜${SITE.name}`,
    description:
      `${SITE.game}（${SITE.gameShort}）のカードを販売中の平均の高い順に並べています。`
      + "30日ぶんの値動きもカードごとにグラフで見られます。",
    // タブ（?type=）はどれも同じ顔ぶれの並び替えなので、本物はここだと伝える
    alternates: { canonical: "/ranking" },
  };
}

export default async function RankingPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const type = pickType(first((await searchParams).type));

  const res = await fetchCards({
    per_page: 200,
    sort: "price_desc",
    long_term: true,
    card_type: type === "all" ? null : type,
  });

  if (!res.ok) {
    return (
      <>
        <h1 className="page-title">カードランキング</h1>
        <ErrorBox error={res.error} />
      </>
    );
  }

  // 載せるのは何らかの金額が出せるカードだけ（BigTile.effectivePrice と同じ基準）。
  // ホームの並びと揃えている。
  const cards = res.data.items.filter((c) => effectivePrice(c) !== null).slice(0, MAX);
  const cardIds = cards.map((c) => c.id);
  const [historyRes, shopHistoryRes] = await Promise.all([
    fetchMiniHistories(cardIds, 30),
    fetchMiniShopHistories(cardIds, 30),
  ]);
  const histories = historyRes.data ?? {};
  const shopHistories = shopHistoryRes.data ?? {};

  return (
    <>
      <div className="section-head accent-price" style={{ marginTop: 4 }}>
        <h1 className="section-head-title">
          カードランキング <small>販売中の平均の高い順</small>
        </h1>
      </div>

      <nav className="rank-tabs">
        {TABS.map((tab) => (
          <Link
            key={tab.key}
            href={tab.href}
            className={`rank-tab ${tab.key === type ? "current" : ""}`}
            aria-current={tab.key === type ? "page" : undefined}
          >
            {tab.label}
          </Link>
        ))}
      </nav>

      {cards.length === 0 ? (
        <div className="empty">価格データがまだありません。</div>
      ) : (
        <div className="big-grid">
          {cards.map((card, i) => (
            <div key={card.id} className="big-grid-item">
              <span className={`big-grid-no ${i < 3 ? `medal-${i + 1}` : ""}`}>{i + 1}</span>
              <BigTile
                card={card}
                points={histories[card.id]}
                shopPoints={shopHistories[card.id]}
              />
            </div>
          ))}
        </div>
      )}

      <div className="home-note">
        相場は Yahoo!フリマ の出品を毎日記録して出しています。販売中の出品が3件に満たない
        カードは売れた価格の平均で並べ、どちらも出せないカードは載せていません。
      </div>
    </>
  );
}
