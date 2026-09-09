import Link from "next/link";
import { fetchBatches, fetchCards, fetchMasterStatus, fetchSparklines } from "@/lib/api";
import { dateLabel } from "@/lib/format";
import type { CardSummary } from "@/lib/types";
import { ErrorBox } from "@/components/ErrorBox";
import { HomeView } from "@/components/HomeView";

export const dynamic = "force-dynamic";

const RANK_SIZE = 8;

const BATCH_STATUS_LABEL: Record<string, string> = {
  success: "成功",
  partial: "一部失敗",
  failed: "失敗",
  running: "実行中",
};

export default async function DashboardPage() {
  const [cardsRes, masterRes, batchRes] = await Promise.all([
    fetchCards({ per_page: 200, sort: "card_id" }),
    fetchMasterStatus(1),
    fetchBatches(1),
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
  const withPrice = cards.filter((c) => c.average_price !== null);
  const withDiff = cards.filter((c) => c.diff_ratio !== null);

  // バトルとサポートは値段の桁が違うので、混ぜるとサポートが1枚も上位に出てこない。
  // 種類ごとに分けて、それぞれの高額カードを見せる。
  const priceOf = (c: CardSummary) => c.average_price ?? c.lowest_asking_price ?? 0;
  const byPrice = (a: CardSummary, b: CardSummary) => priceOf(b) - priceOf(a);
  // 成約がまだ無いカードも、販売中の出品があれば載せる。
  // 「成約があるカードが1枚でもあれば成約のみ」という切り替え方だと、
  // 販売中しか無いカード（実測で12枚）がランキングから丸ごと消えていた。
  const priced = cards.filter(
    (c) => c.average_price !== null || c.lowest_asking_price !== null,
  );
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
    .slice(0, RANK_SIZE);
  const losers = [...withDiff]
    .filter((c) => (c.diff_ratio ?? 0) < 0)
    .sort((a, b) => (a.diff_ratio ?? 0) - (b.diff_ratio ?? 0))
    .slice(0, RANK_SIZE);

  // 横に流すパラレル。値段の付いているものだけ（「—」が流れても意味がない）
  const parallels = priced.filter((c) => c.is_parallel).sort(byPrice).slice(0, 14);
  // 縦の総合ランキング。バトルとサポートを混ぜた通しの順位
  const overall = [...priced].sort(byPrice).slice(0, 15);

  // 小さな折れ線は、ホームに出すカードのぶんだけ1回のクエリでまとめて取る
  const shownIds = [
    ...new Set(
      [...topBattle, ...topSupport, ...gainers, ...losers, ...overall].map((c) => c.id),
    ),
  ];
  const sparkRes = await fetchSparklines(shownIds, 14);

  const master = masterRes.data;
  const lastBatch = batchRes.data?.[0] ?? null;
  const totalAsking = cards.reduce((sum, c) => sum + (c.asking_count ?? 0), 0);

  return (
    <HomeView
      total={cardsRes.data.total}
      totalAsking={totalAsking}
      pricedCount={withPrice.length}
      batchLabel={
        lastBatch ? (BATCH_STATUS_LABEL[lastBatch.status] ?? lastBatch.status) : "未実行"
      }
      batchDate={lastBatch ? dateLabel(lastBatch.started_at) : "最終更新"}
      topBattle={topBattle}
      topSupport={topSupport}
      gainers={gainers}
      losers={losers}
      parallels={parallels}
      overall={overall}
      sparks={sparkRes.data ?? {}}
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
