import Link from "next/link";
import { fetchBatches, fetchCards, fetchMasterStatus } from "@/lib/api";
import { dateLabel, num, yen } from "@/lib/format";
import type { CardSummary } from "@/lib/types";
import { CardArt, isLandscape } from "@/components/CardThumb";
import { Carousel } from "@/components/Carousel";
import { ErrorBox } from "@/components/ErrorBox";

export const dynamic = "force-dynamic";

const RANK_SIZE = 8;

function cardHref(card: CardSummary) {
  return `/cards/${encodeURIComponent(card.card_id ?? card.konami_image_key)}`;
}

/** ランキング1件ぶんの、価格の下に出す小さな増減表示（%のみ）。 */
/** 「現在価格」＋金額＋変動率。参考にしたサイトの並べ方にそろえている。 */
function RankPrice({
  label,
  price,
  ratio,
}: {
  label: string;
  price: number | null;
  ratio?: number | null;
}) {
  // 変動なし(0.0%)は出さない。ほとんどのカードが動かない日に
  // 「0.0%」が並ぶと、肝心の動いたカードが埋もれるため。
  const moved = ratio != null && ratio !== 0;
  return (
    <>
      <div className="rank-tile-label">{label}</div>
      <div className="rank-tile-row">
        <span className="rank-tile-price">{yen(price)}</span>
        {moved ? (
          <span className={`rank-tile-delta ${ratio > 0 ? "diff-up" : "diff-down"}`}>
            {ratio > 0 ? "+" : ""}
            {ratio.toFixed(1)}%
          </span>
        ) : null}
      </div>
    </>
  );
}

/** カード画像つきの横スクロールランキング。 */
function RankCarousel({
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
        <Carousel>
          {cards.map((card, i) => (
            <Link
              key={card.id}
              href={cardHref(card)}
              className={`rank-tile ${isLandscape(card) ? "landscape" : ""}`}
            >
              <div className="rank-tile-art">
                <CardArt card={card} width={146} showChips={false} />
                <span className="rank-tile-no">{i + 1}</span>
              </div>
              <div className="rank-tile-meta">
                <div className="rank-tile-name">{card.name ?? "（名称未入力）"}</div>
                {render(card)}
              </div>
            </Link>
          ))}
        </Carousel>
      )}
    </section>
  );
}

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
  const topBattle = priced.filter((c) => c.card_type !== "support").sort(byPrice).slice(0, RANK_SIZE);
  const topSupport = priced.filter((c) => c.card_type === "support").sort(byPrice).slice(0, RANK_SIZE);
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
      <section className="hero">
        <span className="hero-badge">
          <span className="hero-badge-dot" />
          毎日更新
        </span>
        <h1 className="hero-title">
          <span className="accent">売れた値段</span>だけで、相場を出しています
        </h1>
        <p className="hero-sub">
          出品価格ではなく、実際に取引が成立した価格を記録しています。
          何件の取引にもとづく数字か、何日ぶんを見たかも一緒に出すので、
          どこまで当てにしてよいかが分かります。
        </p>
        <div className="hero-stats">
          <div className="hero-stat">
            <div className="hero-stat-value">{num(cardsRes.data.total)}</div>
            <div className="hero-stat-label">収録カード</div>
          </div>
          <div className="hero-stat">
            <div className="hero-stat-value">{num(totalAsking)}</div>
            <div className="hero-stat-label">追跡中の出品</div>
          </div>
          <div className="hero-stat">
            <div className="hero-stat-value">{num(withPrice.length)}</div>
            <div className="hero-stat-label">相場が付いた枚数</div>
          </div>
          <div className="hero-stat">
            <div className="hero-stat-value" style={{ fontSize: 15 }}>
              {lastBatch ? (batchStatusLabel[lastBatch.status] ?? lastBatch.status) : "未実行"}
            </div>
            <div className="hero-stat-label">
              {lastBatch ? dateLabel(lastBatch.started_at) : "最終更新"}
            </div>
          </div>
        </div>
      </section>

      {master && master.complete < master.total ? (
        <div className="notice" style={{ marginTop: 16 }}>
          <h3>
            カードマスタが未整備です（{master.complete}/{master.total}）
          </h3>
          <Link href="/admin">管理画面で確認する</Link>
        </div>
      ) : null}

      <RankCarousel
        title="高額カード（バトル）"
        note="平均取引価格 ／ 成約が無いカードは販売中の最安"
        cards={topBattle}
        emptyText="価格データがまだありません。"
        render={(c) => (
          <RankPrice
            label={c.average_price !== null ? "現在価格" : "販売中の最安"}
            price={c.average_price ?? c.lowest_asking_price}
            ratio={c.diff_ratio}
          />
        )}
      />

      <RankCarousel
        title="高額カード（サポート）"
        note="平均取引価格 ／ 成約が無いカードは販売中の最安"
        cards={topSupport}
        emptyText="サポートカードの価格データがまだありません。"
        render={(c) => (
          <RankPrice
            label={c.average_price !== null ? "現在価格" : "販売中の最安"}
            price={c.average_price ?? c.lowest_asking_price}
            ratio={c.diff_ratio}
          />
        )}
      />

      <RankCarousel
        title="値上がり"
        note="前日比"
        cards={gainers}
        emptyText="前日比を出すには2日分のデータが必要です。"
        render={(c) => (
          <RankPrice label="現在価格" price={c.average_price} ratio={c.diff_ratio} />
        )}
      />

      <RankCarousel
        title="値下がり"
        note="前日比"
        cards={losers}
        emptyText="前日比を出すには2日分のデータが必要です。"
        render={(c) => (
          <RankPrice label="現在価格" price={c.average_price} ratio={c.diff_ratio} />
        )}
      />

      <p className="faint" style={{ fontSize: 11.5, marginTop: 20 }}>
        取引価格は Yahoo!フリマ の出品を毎日追跡して記録しています。
        追跡を始めた日より前の履歴は取得できないため、実用的な相場になるまで1〜2週間かかります。
      </p>
    </>
  );
}
