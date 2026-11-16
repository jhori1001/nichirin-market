import type { Metadata } from "next";
import { Suspense } from "react";
import { fetchAllCards, orThrow } from "@/lib/api";
import { SITE } from "@/lib/site";
import { CardFilters } from "@/components/CardFilters";
import { CardListFromUrl, CardListView } from "@/components/CardListView";

// 毎日の更新のあとに1回だけ作り、あとは作り置きを出す（docs/03_todo.md の F2）。
// 作り直しは /api/revalidate が行う。見に来た人やロボットが来てもDBは起きない。
// 絞り込み・並び替え（?rarity= など）はブラウザ側（CardListView）で行う。
export const dynamic = "force-static";
export const revalidate = false;

export const metadata: Metadata = {
  title: `カード一覧｜${SITE.game}の相場・価格推移｜${SITE.name}`,
  description:
    `${SITE.game}（${SITE.gameShort}）の収録カードを一覧で。レアリティやパラレルで絞り込み、`
    + "販売中の出品の平均をカードごとに確認できます。",
  // 絞り込みや並び替えを付けたURLも同じ一覧なので、本物はここだと伝える
  alternates: { canonical: "/cards" },
};

export default async function CardsPage() {
  // 値段が付いていないカードも出す。ここは相場表ではなくカードの目録で、
  // 「このセットに何が入っているか」を見に来る人がいる。
  // 出品が無いカードを隠すと、収録カードの一覧として穴が空いてしまう
  // （相場の順位は /ranking のほうで、値の付いたものだけを並べている）。
  // 取れなければ作り置きを更新しない（前の日のページが出続ける）
  // 値上がり順・値下がり順の期間タブ（7・30・60・90日）に使うので long_term を付ける（2026-11-16）
  const all = orThrow(await fetchAllCards({ sort: "card_id", long_term: true }));
  // 絞り込みの選択肢も全カードから作る。そうしないと、出品がまだ無い弾が
  // 「弾」の選択肢に出てこない
  const rarityOptions = ["UR", "SR", "R", "C", "PR"].filter((r) => all.some((c) => c.rarity === r));
  // 弾は決め打ちにしない。2弾が追加されれば自動で選択肢に出る
  const seriesOptions = [...new Set(all.map((c) => c.series).filter(Boolean))].sort() as string[];

  return (
    <>
      <h1 className="page-title">カード</h1>

      <Suspense fallback={<div className="toolbar" />}>
        <CardFilters rarityOptions={rarityOptions} seriesOptions={seriesOptions} />
      </Suspense>

      {/* 作り置きのHTMLには条件なしの1ページ目を入れておく（検索エンジン向けにも中身がある）。
          ブラウザで開くと URL の条件に合わせて並び直す */}
      <Suspense fallback={<CardListView cards={all} />}>
        <CardListFromUrl cards={all} />
      </Suspense>
    </>
  );
}
