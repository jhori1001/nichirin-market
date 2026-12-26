import type { Metadata } from "next";
import { Suspense } from "react";
import { fetchAllCards, orThrow } from "@/lib/api";
import { effectivePrice } from "@/lib/effectivePrice";
import { SITE } from "@/lib/site";
import { RankingFromUrl, RankingView } from "@/components/RankingView";

// 毎日の更新のあとに1回だけ作り、あとは作り置きを出す（docs/03_todo.md の F2）。
// 並び（?sort=）・種類（?type=）の切り替えはブラウザ側（RankingView）で行う。
export const dynamic = "force-static";
export const revalidate = false;

/**
 * ランキングのページ（2026-12-26 作り直し）。
 *
 * 高い順は 1〜3位を表彰台、4位からは1行1枚のリスト。値上がり・値下がりにも切り替えられる。
 * カードごとのグラフはやめた（1画面に1〜2枚しか見えずページがとても長かった）ので、値動きの履歴は読まない。
 */

export const metadata: Metadata = {
  title: `カードランキング｜${SITE.game}の相場・価格推移｜${SITE.name}`,
  description:
    `${SITE.game}（${SITE.gameShort}）のカードを販売中の平均の高い順に並べています。`
    + "前日からの値上がり・値下がりの大きいカードにも切り替えられます。",
  // タブ（?type=）はどれも同じ顔ぶれの並び替えなので、本物はここだと伝える
  alternates: { canonical: "/ranking" },
};

export default async function RankingPage() {
  // 取れなければ作り置きを更新しない（前の日のページが出続ける）
  const all = orThrow(await fetchAllCards({ sort: "price_desc", long_term: true }));

  // 載せるのは何らかの金額が出せるカードだけ（BigTile.effectivePrice と同じ基準）。
  // 高い順は RankingView が種類ごとに上位40枚を出す。値上がり・値下がりは全部の中から選ぶ
  const cards = all.filter((c) => effectivePrice(c) !== null);
  const props = { cards };

  return (
    <>
      <div className="section-head accent-price" style={{ marginTop: 4 }}>
        <h1 className="section-head-title">
          カードランキング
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
