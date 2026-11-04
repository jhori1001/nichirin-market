import type { Metadata } from "next";
import { Suspense } from "react";
import { fetchAllCards, fetchMiniHistories, fetchMiniShopHistories, orThrow } from "@/lib/api";
import { effectivePrice } from "@/lib/effectivePrice";
import { SITE } from "@/lib/site";
import { RankingFromUrl, RankingView } from "@/components/RankingView";

// 毎日の更新のあとに1回だけ作り、あとは作り置きを出す（docs/03_todo.md の F2）。
// タブ（?type=）の切り替えはブラウザ側（RankingView）で行う。
export const dynamic = "force-static";
export const revalidate = false;

/**
 * ランキングのページ。
 *
 * ホームの「総合カードランキング」を押した先。ホームと同じ、
 * カードの絵・相場・グラフが1枚に収まったタイルをそのまま並べる。
 * 一覧（/cards）に飛ばすと絵と値段だけになってグラフが消えてしまい、
 * 押す前と押したあとで見えるものが変わってしまう。
 */

/** タブごとに最大40枚。3つのタブで重なるので、その和だけ履歴を取る */
const MAX = 40;

export const metadata: Metadata = {
  title: `カードランキング｜${SITE.game}の相場・価格推移｜${SITE.name}`,
  description:
    `${SITE.game}（${SITE.gameShort}）のカードを販売中の平均の高い順に並べています。`
    + "30日ぶんの値動きもカードごとにグラフで見られます。",
  // タブ（?type=）はどれも同じ顔ぶれの並び替えなので、本物はここだと伝える
  alternates: { canonical: "/ranking" },
};

export default async function RankingPage() {
  // 取れなければ作り置きを更新しない（前の日のページが出続ける）
  const all = orThrow(await fetchAllCards({ sort: "price_desc", long_term: true }));

  // 載せるのは何らかの金額が出せるカードだけ（BigTile.effectivePrice と同じ基準）。
  // ホームの並びと揃えている。タブ（すべて・バトル・サポート）ごとに上位40枚
  const priced = all.filter((c) => effectivePrice(c) !== null);
  const cards = [
    ...priced.slice(0, MAX),
    ...priced.filter((c) => c.card_type === "battle").slice(0, MAX),
    ...priced.filter((c) => c.card_type === "support").slice(0, MAX),
  ].filter((c, i, list) => list.findIndex((x) => x.id === c.id) === i);
  // 並びは高い順のまま（重複を除いた後も、元の priced の順に戻す）
  const order = new Map(priced.map((c, i) => [c.id, i]));
  cards.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));

  const cardIds = cards.map((c) => c.id);
  const [historyRes, shopHistoryRes] = await Promise.all([
    fetchMiniHistories(cardIds, 30),
    fetchMiniShopHistories(cardIds, 30),
  ]);
  const props = {
    cards,
    histories: orThrow(historyRes),
    shopHistories: orThrow(shopHistoryRes),
  };

  return (
    <>
      <div className="section-head accent-price" style={{ marginTop: 4 }}>
        <h1 className="section-head-title">
          カードランキング <small>販売中の平均の高い順</small>
        </h1>
      </div>

      <Suspense fallback={<RankingView {...props} />}>
        <RankingFromUrl {...props} />
      </Suspense>

      <div className="home-note">
        相場は Yahoo!フリマ の出品を毎日記録して出しています。販売中の出品が3件に満たない
        カードは売れた価格の平均で並べ、どちらも出せないカードは載せていません。
      </div>
    </>
  );
}
