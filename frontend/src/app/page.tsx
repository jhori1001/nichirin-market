import Link from "next/link";
import { apiGet } from "@/lib/api";
import { dateLabel, num, yen } from "@/lib/format";
import type { BatchOut, CardListResponse, CardSummary, MasterStatus } from "@/lib/types";
import { CardArtMini } from "@/components/CardThumb";
import { DiffCell } from "@/components/Badges";
import { ErrorBox } from "@/components/ErrorBox";

export const dynamic = "force-dynamic";

const RANK_SIZE = 6;

function cardHref(card: CardSummary) {
  return `/cards/${encodeURIComponent(card.card_id ?? card.konami_image_key)}`;
}

function RankList({
  title,
  note,
  cards,
  render,
  emptyText,
}: {
  title: string;
  note: string;
  cards: CardSummary[];
  render: (card: CardSummary) => React.ReactNode;
  emptyText: string;
}) {
  return (
    <section>
      <h2 className="section-title">
        {title} <small>{note}</small>
      </h2>
      {cards.length === 0 ? (
        <div className="empty">{emptyText}</div>
      ) : (
        <div className="panel" style={{ padding: "4px 12px" }}>
          {cards.map((card, i) => (
            <Link key={card.id} href={cardHref(card)} className="rank-row">
              <span className="rank-no">{i + 1}</span>
              <CardArtMini card={card} />
              <span className="rank-body">
                <span className="rank-name">{card.name ?? "（名称未入力）"}</span>
                <span className="faint mono" style={{ display: "block", fontSize: 11 }}>
                  {card.card_id ?? ""} {card.is_parallel ? "パラレル" : ""}
                </span>
              </span>
              <span className="rank-value">{render(card)}</span>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}

export default async function DashboardPage() {
  const [cardsRes, masterRes, batchRes] = await Promise.all([
    apiGet<CardListResponse>("/api/cards?per_page=200&sort=card_id"),
    apiGet<MasterStatus>("/api/admin/master/status?limit=1"),
    apiGet<BatchOut[]>("/api/admin/batches?limit=1"),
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
  const withPrice = cards.filter((c) => c.median_price !== null);
  const withAsking = cards.filter((c) => c.lowest_asking_price !== null);
  const withDiff = cards.filter((c) => c.diff_ratio !== null);

  const topPrice = [...(withPrice.length ? withPrice : withAsking)]
    .sort(
      (a, b) =>
        (b.median_price ?? b.lowest_asking_price ?? 0) -
        (a.median_price ?? a.lowest_asking_price ?? 0),
    )
    .slice(0, RANK_SIZE);
  const gainers = [...withDiff]
    .filter((c) => (c.diff_ratio ?? 0) > 0)
    .sort((a, b) => (b.diff_ratio ?? 0) - (a.diff_ratio ?? 0))
    .slice(0, RANK_SIZE);
  const losers = [...withDiff]
    .filter((c) => (c.diff_ratio ?? 0) < 0)
    .sort((a, b) => (a.diff_ratio ?? 0) - (b.diff_ratio ?? 0))
    .slice(0, RANK_SIZE);

  const master = masterRes.data;
  const lastBatch = batchRes.data?.[0] ?? null;
  const totalAsking = cards.reduce((sum, c) => sum + (c.asking_count ?? 0), 0);

  const batchStatusLabel: Record<string, string> = {
    success: "成功",
    partial: "一部失敗",
    failed: "失敗",
    running: "実行中",
  };

  return (
    <>
      <h1 className="page-title">ホーム</h1>
      <p className="page-sub">鬼滅の刃 日輪バトルスラッシュ カード相場</p>

      <section className="stat-row">
        <div className="panel">
          <div className="stat-label">カード</div>
          <div className="stat-value">{num(cardsRes.data.total)}</div>
          <div className="stat-note">公式サイト掲載中</div>
        </div>
        <div className="panel">
          <div className="stat-label">追跡中の出品</div>
          <div className="stat-value">{num(totalAsking)}</div>
          <div className="stat-note">Yahoo!フリマ 販売中</div>
        </div>
        <div className="panel">
          <div className="stat-label">成約相場あり</div>
          <div className="stat-value">{num(withPrice.length)}</div>
          <div className="stat-note">
            {withPrice.length === 0 ? "売れ次第たまります" : "枚のカードで算出済み"}
          </div>
        </div>
        <div className="panel">
          <div className="stat-label">最終更新</div>
          <div className="stat-value" style={{ fontSize: 16 }}>
            {lastBatch ? (batchStatusLabel[lastBatch.status] ?? lastBatch.status) : "未実行"}
          </div>
          <div className="stat-note">
            {lastBatch ? dateLabel(lastBatch.started_at) : "—"}
          </div>
        </div>
      </section>

      {master && master.complete < master.total ? (
        <div className="notice" style={{ marginTop: 16 }}>
          <h3>カードマスタが未整備です（{master.complete}/{master.total}）</h3>
          <Link href="/admin">管理画面で確認する</Link>
        </div>
      ) : null}

      <RankList
        title="高額カード"
        note={withPrice.length ? "成約中央値" : "販売中の最安値"}
        cards={topPrice}
        emptyText="価格データがまだありません。"
        render={(c) => yen(c.median_price ?? c.lowest_asking_price)}
      />

      <RankList
        title="値上がり"
        note="前日比"
        cards={gainers}
        emptyText="前日比を出すには2日分のデータが必要です。"
        render={(c) => <DiffCell amount={c.diff_amount} ratio={c.diff_ratio} label={c.diff_label} />}
      />

      <RankList
        title="値下がり"
        note="前日比"
        cards={losers}
        emptyText="前日比を出すには2日分のデータが必要です。"
        render={(c) => <DiffCell amount={c.diff_amount} ratio={c.diff_ratio} label={c.diff_label} />}
      />

      <p className="faint" style={{ fontSize: 11.5, marginTop: 20 }}>
        成約価格は Yahoo!フリマ の出品を毎日追跡して記録しています。
        追跡を始めた日より前の履歴は取得できないため、実用的な相場になるまで1〜2週間かかります。
      </p>
    </>
  );
}
