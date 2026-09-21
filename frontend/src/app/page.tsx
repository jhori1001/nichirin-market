import type { Metadata } from "next";
import Link from "next/link";
import { fetchBatches, fetchCards, fetchMasterStatus, fetchMiniHistories } from "@/lib/api";
import { dateLabel } from "@/lib/format";
import type { CardSummary } from "@/lib/types";
import { ErrorBox } from "@/components/ErrorBox";
import { HomeView } from "@/components/HomeView";

export const dynamic = "force-dynamic";

// 同じ中身が別のURLでも開ける（末尾スラッシュなど）ときに、
// どれを本物として数えるかを検索エンジンに伝える
export const metadata: Metadata = {
  alternates: { canonical: "/" },
};

// ホームの横並びは、どれも5枚まで。6枚目に「すべて見る」を置くので、
// 画面に収まる枚数をそろえてある
const RANK_SIZE = 5;
const CHANGE_RANK_SIZE = 5;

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
  const [cardsRes, masterRes, batchRes] = await Promise.all([
    // タイルに7日・30日の変動を出すので long_term を付ける（クエリが2本増える）
    fetchCards({ per_page: 200, sort: "card_id", long_term: true }),
    fetchMasterStatus(1),
    // 「最終更新」は毎日の追跡の結果を出す。手で流した別の処理まで拾うと、
    // それが失敗しただけでホームが「失敗」になってしまう
    fetchBatches(1, "track_yahoo_flea"),
  ]);

  if (!cardsRes.ok) {
    return (
      <>
        <h1 className="page-title">ホーム</h1>
        <ErrorBox error={cardsRes.error} />
      </>
    );
  }

  const cards = cardsRes.data.items;
  const withPrice = cards.filter((c) => c.display_price !== null);
  const withDiff = cards.filter((c) => c.diff_ratio !== null);

  // バトルとサポートは値段の桁が違うので、混ぜるとサポートが1枚も上位に出てこない。
  // 種類ごとに分けて、それぞれの高額カードを見せる。
  const priceOf = (c: CardSummary) => c.display_price ?? 0;
  const byPrice = (a: CardSummary, b: CardSummary) => priceOf(b) - priceOf(a);
  // ランキングに載せるのは、相場が出せているカードだけ（販売中の平均か、売れた価格の平均）。
  // 出品が1〜2件の希望価格だけでは相場にしない。1人の値付けで順位が決まってしまう。
  const priced = cards.filter((c) => c.display_price !== null);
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
  const parallels = priced.filter((c) => c.is_parallel).sort(byPrice).slice(0, 14);
  // 縦の総合ランキング。バトルとサポートを混ぜた通しの順位。
  // ここも5枚で止めて、6行目を「すべて見る」にする
  const overall = [...priced].sort(byPrice).slice(0, RANK_SIZE);

  // グラフを出すのは高額カード（バトル・サポート）だけなので、その分だけまとめて取る
  const historyRes = await fetchMiniHistories(
    [...new Set([...topBattle, ...topSupport].map((c) => c.id))],
    30,
  );

  const master = masterRes.data;
  const lastBatch = batchRes.data?.[0] ?? null;
  const totalAsking = cards.reduce((sum, c) => sum + (c.asking_count ?? 0), 0);

  return (
    <HomeView
      total={cardsRes.data.total}
      totalAsking={totalAsking}
      pricedCount={withPrice.length}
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
      histories={historyRes.data ?? {}}
      notice={
        master && master.complete < master.total ? (
          <div className="notice" style={{ marginTop: 16 }}>
            <h3>
              カードマスタが未整備です（{master.complete}/{master.total}）
            </h3>
            <Link href="/admin">管理画面で確認する</Link>
          </div>
        ) : null
      }
    />
  );
}
