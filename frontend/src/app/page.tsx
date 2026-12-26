import type { Metadata } from "next";
import Link from "next/link";
import { fetchAllCards, fetchBatches, fetchMiniHistories, fetchMiniShopHistories, fetchTrackedListingCount, orThrow } from "@/lib/api";
import { dateLabel } from "@/lib/format";
import type { CardSummary } from "@/lib/types";
import { effectivePrice } from "@/lib/effectivePrice";
import { HomeView } from "@/components/HomeView";
import { pickParallels } from "@/components/ParallelStrip";
import { NewCardsNotice } from "@/components/NewCardsNotice";
import { HomeBlogTop } from "@/components/BlogSidebar";

// 毎日の更新のあとに1回だけ作り、あとは作り置きを出す（docs/03_todo.md の F2）。
// 見に来た人やロボットが来てもDBは起きない。作り直しは /api/revalidate が行う。
export const dynamic = "force-static";
export const revalidate = false;

// 同じ中身が別のURLでも開ける（末尾スラッシュなど）ときに、
// どれを本物として数えるかを検索エンジンに伝える
export const metadata: Metadata = {
  alternates: { canonical: "/" },
};

// ホームの横並びは、どれも5枚まで。6枚目に「すべて見る」を置くので、
// 画面に収まる枚数をそろえてある
const RANK_SIZE = 5;
const CHANGE_RANK_SIZE = 5;

// お知らせに出す「新しく追加されたカード」の対象期間と上限枚数。
// cards.first_seen_at はカードを初めてDBに入れた日時（以後更新されない）なので、
// 「追加されたカード」の目印として使える。
const NEW_CARD_WINDOW_DAYS = 14;

// ホームの「更新状態」。毎日の更新が動いていれば Active。
// 一部の取得に失敗しても、更新自体は動いていて数字も出ているので Active のまま。
// 更新そのものが失敗したときだけ、動いていないと分かる表示にする。
const BATCH_STATUS_LABEL: Record<string, string> = {
  success: "Active",
  partial: "Active",
  running: "Active",
  failed: "停止中",
};

export default async function DashboardPage() {
  const [cardsRes, batchRes] = await Promise.all([
    // タイルに7日・30日の変動を出すので long_term を付ける（クエリが2本増える）
    fetchAllCards({ sort: "card_id", long_term: true }),
    // 「最終更新」は毎日の追跡の結果を出す。手で流した別の処理まで拾うと、
    // それが失敗しただけでホームが「失敗」になってしまう
    fetchBatches(1, "track_yahoo_flea"),
  ]);

  // 取れなければ作り置きを更新しない（前の日のページが出続ける）
  orThrow(batchRes);

  const cards = orThrow(cardsRes);
  const withDiff = cards.filter((c) => c.diff_ratio !== null);

  // バトルとサポートは値段の桁が違うので、混ぜるとサポートが1枚も上位に出てこない。
  // 種類ごとに分けて、それぞれの高額カードを見せる。
  //
  // 並び順・採用判定は、実際にタイルへ出す金額（BigTile.effectivePrice）に揃える。
  // サポートはショップ参考価格優先、バトルはフリマ優先（2026-10-05）。
  const priceOf = (c: CardSummary) => effectivePrice(c) ?? 0;
  const byPrice = (a: CardSummary, b: CardSummary) => priceOf(b) - priceOf(a);
  // ランキングに載せるのは、何らかの金額が出せるカードだけ。
  // 出品が1〜2件の希望価格だけでは相場にしない。1人の値付けで順位が決まってしまう。
  const priced = cards.filter((c) => effectivePrice(c) !== null);
  const topBattle = priced
    .filter((c) => c.card_type !== "support")
    .sort(byPrice)
    .slice(0, RANK_SIZE);
  const topSupport = priced
    .filter((c) => c.card_type === "support")
    .sort(byPrice)
    .slice(0, RANK_SIZE);
  const gainers = [...withDiff]
    .filter((c) => (c.diff_ratio ?? 0) > 0)
    .sort((a, b) => (b.diff_ratio ?? 0) - (a.diff_ratio ?? 0))
    .slice(0, CHANGE_RANK_SIZE);
  const losers = [...withDiff]
    .filter((c) => (c.diff_ratio ?? 0) < 0)
    .sort((a, b) => (a.diff_ratio ?? 0) - (b.diff_ratio ?? 0))
    .slice(0, CHANGE_RANK_SIZE);

  // 横に流すパラレル。値段の付いているものだけ（「—」が流れても意味がない）
  const parallels = pickParallels(cards);
  // 縦の総合ランキング。バトルとサポートを混ぜた通しの順位。
  // ここも5枚で止めて、6行目を「すべて見る」にする
  const overall = [...priced].sort(byPrice).slice(0, RANK_SIZE);

  // グラフを出すのは高額カード（バトル・サポート）だけなので、その分だけまとめて取る。
  // 30日分だと重くなるので、ホームは7日固定にする（2026-09-30）。
  const tileIds = [...new Set([...topBattle, ...topSupport].map((c) => c.id))];
  const [historyRes, shopHistoryRes, trackedRes] = await Promise.all([
    fetchMiniHistories(tileIds, 7),
    // ショップ参考価格は低頻度（1日1値）なので、フリマより広めの期間で取る
    fetchMiniShopHistories(tileIds, 30),
    fetchTrackedListingCount(),
  ]);

  const lastBatch = batchRes.data?.[0] ?? null;
  // 「追跡中の出品」: 最新の日に見えた、採用した販売中の出品の件数（2026-12-13〜、アイカツと同じ数え方）。
  // 取れなかったときだけ、前のカードごとの件数の合計に戻す
  const totalAsking = trackedRes.data ?? cards.reduce((sum, c) => sum + (c.asking_count ?? 0), 0);

  const newCardCutoff = Date.now() - NEW_CARD_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  // 枚数の上限は NewCardsNotice の中でかける（弾ごとに1行にまとめてから数えるため）
  const newCards = [...cards]
    .filter((c) => new Date(c.first_seen_at).getTime() >= newCardCutoff)
    .sort((a, b) => new Date(b.first_seen_at).getTime() - new Date(a.first_seen_at).getTime());

  return (
    <>
    {/* パソコンだけ、一番上に最新の記事（ブログの形。スマホでは CSS で隠す。2026-12-26） */}
    <HomeBlogTop />
    <HomeView
      total={cards.length}
      totalAsking={totalAsking}
      batchLabel={
        lastBatch ? (BATCH_STATUS_LABEL[lastBatch.status] ?? "確認中") : "未実行"
      }
      batchDate={lastBatch ? dateLabel(lastBatch.started_at) : ""}
      topBattle={topBattle}
      topSupport={topSupport}
      gainers={gainers}
      losers={losers}
      parallels={parallels}
      overall={overall}
      histories={orThrow(historyRes)}
      shopHistories={orThrow(shopHistoryRes)}
      notice={<NewCardsNotice cards={newCards} />}
    />
    </>
  );
}
