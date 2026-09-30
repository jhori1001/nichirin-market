import Link from "next/link";
import { basisLabel, dayLabel, num, yen } from "@/lib/format";
import type { CardSummary, PricePoint } from "@/lib/types";
import { CardArt } from "@/components/CardThumb";
import { LazyChart } from "@/components/LazyChart";

export const cardHref = (card: CardSummary) =>
  `/cards/${encodeURIComponent(card.card_id ?? card.konami_image_key)}`;

/** 相場を出している状態（美品、無ければすべて）の行。 */
export function shownCondition(card: CardSummary) {
  return (
    card.conditions.find((x) => x.grade === "mint" && x.display_price !== null) ??
    card.conditions.find((x) => x.grade === "all") ??
    null
  );
}

/** 増減を「+1,000円」の形で出す。値が無ければ「—」。 */
function Change({ amount, ratio }: { amount: number | null; ratio: number | null }) {
  if (amount === null || ratio === null) return <span className="diff-none">—</span>;
  const cls = amount > 0 ? "diff-up" : amount < 0 ? "diff-down" : "diff-none";
  const sign = amount > 0 ? "+" : "";
  return (
    <span className={cls}>
      <span className="stat-mini-value">
        {sign}
        {yen(amount)}
      </span>
    </span>
  );
}

/**
 * 詳細ページの上段と同じ形をした、大きめのタイル。
 *
 * ホームの総合カードランキングで横に並べるほか、ランキングのページでも
 * そのまま格子に並べて使う。どちらも「カードの絵・相場・グラフ」が
 * 一枚に収まっている必要があるので、同じ部品を共有する。
 */
export function BigTile({
  card,
  points,
  dense = false,
}: {
  card: CardSummary;
  points?: PricePoint[];
  /** 2枚並べる場所に置くとき。中のグラフの軸を細くする */
  dense?: boolean;
}) {
  const cond = shownCondition(card);
  const hasPrice = card.display_price !== null;
  const bySold = card.display_basis === "sold";

  return (
    // タイル全体をリンクにする。Carousel 側がドラッグと純粋なクリックを
    // 区別してくれるので（moved フラグ）、横にスライドさせている途中で
    // 指を離しても詳細ページには飛ばない。
    <Link href={cardHref(card)} className="big-tile">
      <div className="big-tile-head">
      {/* 詳細ページと同じ並びで、名前を先に置く */}
      <div className="big-tile-name">{card.name ?? "（名称未入力）"}</div>
      <div className="chip-row big-tile-chips">
        <span className="badge mono">{card.card_id ?? "ID未設定"}</span>
        {card.rarity ? (
          <span className={`badge ${card.rarity === "UR" ? "badge-ur" : ""}`}>{card.rarity}</span>
        ) : null}
        {card.is_parallel ? <span className="badge badge-parallel">パラレル</span> : null}
      </div>

      <div className="big-tile-body">
        <div className="big-tile-art">
          <CardArt card={card} showChips={false} />
        </div>

        <div className="panel big-tile-panel">
          <div className="stat-label">{basisLabel(card.display_basis)}</div>
          <div className={`price-hero ${hasPrice ? "" : "no-data"}`}>{hasPrice ? yen(card.display_price) : "データ無"}</div>
          {card.display_date ? (
            <div className="price-asof">{dayLabel(card.display_date)}時点</div>
          ) : null}
          <div className="big-tile-diff">
            <Change amount={card.diff_amount} ratio={card.diff_ratio} />
          </div>
          <div className="stat-mini-row">
            <div className="stat-mini-item">
              <span className="stat-mini-label">{bySold ? "取引件数" : "出品数"}</span>
              <span className="stat-mini-value">
                {num((bySold ? card.sample_count : card.asking_count) ?? 0)}件
              </span>
            </div>
            <div className="stat-mini-item">
              <span className="stat-mini-label">7日間</span>
              <Change
                amount={cond?.change_7d_amount ?? null}
                ratio={cond?.change_7d_ratio ?? null}
              />
            </div>
            <div className="stat-mini-item">
              <span className="stat-mini-label">30日間</span>
              <Change
                amount={cond?.change_30d_amount ?? null}
                ratio={cond?.change_30d_ratio ?? null}
              />
            </div>
          </div>
        </div>
      </div>
      </div>

      {/* グラフの枠は必ず置く。記録が少ないカードだけ枠ごと消えると、
          横に並べたとき1枚だけ背が低くなって崩れて見える。
          期間の切り替えと線の出し分けは出さない。7日ぶんを固定で見せる
          （もとは30日だったが、ホームが重いとの指摘で2026-09-30に短縮）。
          細かく見たい人は詳細ページへ（タイル自体がリンクなので、
          どこを押しても開く）。 */}
      <div className="big-tile-chart panel">
        {points && points.length > 0 ? (
          <LazyChart points={points} dense={dense} />
        ) : (
          <div className="chart-box chart-empty">
            <span>記録がたまるとグラフが出ます</span>
          </div>
        )}
      </div>

      {/* タイル全体が <Link> になったので、入れ子の <a> にならないよう
          ただの見た目（span）にしてある。押せるのはタイル全体。 */}
      <span className="big-tile-more">
        詳細を見る <span aria-hidden="true">→</span>
      </span>
    </Link>
  );
}
