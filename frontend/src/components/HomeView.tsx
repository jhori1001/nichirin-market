import Link from "next/link";
import { num, yen } from "@/lib/format";
import type { CardSummary, PricePoint } from "@/lib/types";
import { CardArt, isLandscape } from "@/components/CardThumb";
import { Carousel } from "@/components/Carousel";
import { Marquee } from "@/components/Marquee";
import { ConfidenceBadge } from "@/components/Badges";
import { PriceChart } from "@/components/PriceChart";

const cardHref = (card: CardSummary) =>
  `/cards/${encodeURIComponent(card.card_id ?? card.konami_image_key)}`;

const CARD_TYPE_LABEL: Record<string, string> = { battle: "バトル", support: "サポート" };

/** 一覧のタイルと同じ考え方で、表に出す金額を決める。 */
const priceOf = (c: CardSummary) => c.average_price ?? c.lowest_asking_price;

/** 相場を出している状態（美品、無ければすべて）の行。 */
function shownCondition(card: CardSummary) {
  return (
    card.conditions.find((x) => x.grade === "mint" && x.average_price !== null) ??
    card.conditions.find((x) => x.grade === "all") ??
    null
  );
}

function change7(card: CardSummary): number | null {
  return shownCondition(card)?.change_7d_amount ?? null;
}

/** 増減を「+1,000円 +8.0%」の形で出す。値が無ければ「—」。 */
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
      <span className="stat-mini-pct">
        {sign}
        {ratio.toFixed(1)}%
      </span>
    </span>
  );
}

/**
 * 詳細ページの上段と同じ形をした、大きめのタイル。
 * 高額カード（バトル）だけこれを使い、横に並べてスクロールさせる。
 */
function BigTile({ card, points }: { card: CardSummary; points?: PricePoint[] }) {
  const cond = shownCondition(card);
  const hasSold = card.average_price !== null;

  return (
    <div className="big-tile">
      {/* ページを移るのは「詳細を見る」だけ。画像や数字を触っただけでは移らない
          （横にスライドさせようとして画像を掴むと飛んでしまうため） */}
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
          <div className="stat-label">{hasSold ? "平均取引価格" : "販売中の最安値"}</div>
          <div className="price-hero">
            {yen(hasSold ? card.average_price : card.lowest_asking_price)}
          </div>
          <div className="big-tile-diff">
            <Change amount={card.diff_amount} ratio={card.diff_ratio} />
          </div>
          <div className="chip-row" style={{ marginTop: 6 }}>
            <ConfidenceBadge confidence={card.confidence} sampleCount={card.sample_count} />
          </div>

          <div className="stat-mini-row">
            <div className="stat-mini-item">
              <span className="stat-mini-label">データ数</span>
              <span className="stat-mini-value">{num(card.sample_count ?? 0)}件</span>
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

      {points && points.length >= 2 ? (
        // 期間の切り替えと線の出し分けは出さない。30日ぶんを固定で見せる。
        // 細かく見たい人は「詳細を見る」から詳細ページへ。
        <div className="big-tile-chart panel">
          <PriceChart points={points} showLegend={false} />
        </div>
      ) : null}

      <Link href={cardHref(card)} className="big-tile-more">
        詳細を見る <span aria-hidden="true">→</span>
      </Link>
    </div>
  );
}

/** 「現在価格」＋金額＋変動率。 */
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
  accent,
  moreHref,
  cards,
  render,
  emptyText,
}: {
  title: string;
  note: string;
  /** 見出し左の色帯。並んだ4本の列を見分けるための目印 */
  accent: "price" | "up" | "down";
  moreHref: string;
  cards: CardSummary[];
  render: (card: CardSummary) => React.ReactNode;
  emptyText: string;
}) {
  return (
    <section className="rank-section">
      <div className={`section-head accent-${accent}`}>
        <h2 className="section-head-title">
          {title} <small>{note}</small>
        </h2>
        <Link href={moreHref} className="section-more">
          すべて見る
        </Link>
      </div>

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
                {/* 上位3枚は色を変える。順位が一目で分かるように */}
                <span className={`rank-tile-no ${i < 3 ? `medal-${i + 1}` : ""}`}>{i + 1}</span>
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

/** 1行ぶんの縦ランキング。画像・名前・価格・前日比・7日前を並べる。 */
function RankRow({ card, no }: { card: CardSummary; no: number }) {
  const price = priceOf(card);
  const ratio = card.diff_ratio;
  const moved = ratio != null && ratio !== 0;
  const before7 = price !== null && change7(card) !== null ? price - (change7(card) as number) : null;

  return (
    <Link href={cardHref(card)} className="rank-row-item">
      <span className={`rank-row-no ${no <= 3 ? `medal-${no}` : ""}`}>{no}</span>
      <div className="rank-row-art">
        <CardArt card={card} showChips={false} />
      </div>
      <div className="rank-row-body">
        <div className="rank-row-name">{card.name ?? "（名称未入力）"}</div>
        <div className="rank-row-price">
          {yen(price)}
          {moved ? (
            <span className={`rank-row-delta ${ratio > 0 ? "diff-up" : "diff-down"}`}>
              （{ratio > 0 ? "+" : ""}
              {yen(card.diff_amount)}）
            </span>
          ) : null}
        </div>
        <dl className="rank-row-kv">
          {before7 !== null ? (
            <>
              <dt>7日前</dt>
              <dd>{yen(before7)}</dd>
            </>
          ) : null}
          <dt>レアリティ</dt>
          <dd>
            {card.rarity ?? "—"}
            {card.is_parallel ? " パラレル" : ""}
          </dd>
          <dt>種別</dt>
          <dd>{CARD_TYPE_LABEL[card.card_type] ?? card.card_type}</dd>
        </dl>
      </div>
    </Link>
  );
}

/**
 * ホームの中身。
 *
 * データの取得はページ側でやる。ここは見た目だけを持つので、
 * DBに繋がらない環境でも仮のデータを渡せば表示を確かめられる。
 */
export function HomeView({
  total,
  totalAsking,
  pricedCount,
  batchLabel,
  batchDate,
  topBattle,
  topSupport,
  gainers,
  losers,
  parallels,
  overall,
  histories,
  notice,
}: {
  total: number;
  totalAsking: number;
  pricedCount: number;
  batchLabel: string;
  batchDate: string;
  topBattle: CardSummary[];
  topSupport: CardSummary[];
  gainers: CardSummary[];
  losers: CardSummary[];
  /** 横に流すパラレルカード */
  parallels: CardSummary[];
  /** 縦に並べる総合ランキング */
  overall: CardSummary[];
  /** カードID → 直近の相場。高額カード（バトル）のグラフに使う */
  histories: Record<number, PricePoint[]>;
  notice?: React.ReactNode;
}) {
  const priceLabel = (c: CardSummary) =>
    c.average_price !== null ? "現在価格" : "販売中の最安";

  return (
    <>
      <section className="hero">
        {/* 見出しは画像。中の文字は検索にも読み上げにも渡らないので、
            同じ内容の h1 を字だけ置いて画面からは隠している。 */}
        <h1 className="visually-hidden">
          フリマの実売データでわかる！バトスラ最新相場。
          値上がり・値下がりと最新の取引価格を、カード別に毎日更新しています。
        </h1>
        <picture>
          <source srcSet="/hero.webp" type="image/webp" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            className="hero-banner"
            src="/hero.jpg"
            alt=""
            width={1600}
            height={900}
            fetchPriority="high"
          />
        </picture>

        <div className="hero-body">
          <Link href="/cards" className="hero-cta">
            カードを探す <span aria-hidden="true">→</span>
          </Link>
        </div>

        <div className="hero-stats">
          <div className="hero-stat">
            <div className="hero-stat-value">{num(total)}</div>
            <div className="hero-stat-label">収録カード</div>
          </div>
          <div className="hero-stat">
            <div className="hero-stat-value">{num(totalAsking)}</div>
            <div className="hero-stat-label">追跡中の出品</div>
          </div>
          <div className="hero-stat">
            <div className="hero-stat-value">{num(pricedCount)}</div>
            <div className="hero-stat-label">相場が付いた枚数</div>
          </div>
          <div className="hero-stat">
            <div className="hero-stat-value small">{batchLabel}</div>
            <div className="hero-stat-label">{batchDate}</div>
          </div>
        </div>
      </section>

      {notice}

      {parallels.length > 0 ? (
        <section className="rank-section">
          <div className="section-head accent-price">
            <h2 className="section-head-title">
              パラレルカード <small>絵柄ちがいの特別仕様</small>
            </h2>
            <Link href="/cards?is_parallel=true&sort=price_desc" className="section-more">
              すべて見る
            </Link>
          </div>
          <Marquee seconds={Math.max(40, parallels.length * 5)}>
            {parallels.map((card) => (
              <Link key={card.id} href={cardHref(card)} className="flow-tile">
                <CardArt card={card} showChips={false} />
                <span className="flow-tile-price">{yen(priceOf(card))}</span>
              </Link>
            ))}
          </Marquee>
        </section>
      ) : null}

      <section className="rank-section">
        <div className="section-head accent-price">
          <h2 className="section-head-title">
            総合カードランキング <small>平均取引価格の高い順</small>
          </h2>
          <Link href="/cards?card_type=battle&sort=price_desc" className="section-more">
            すべて見る
          </Link>
        </div>
        {topBattle.length === 0 ? (
          <div className="empty">価格データがまだありません。</div>
        ) : (
          <Carousel variant="snap-one">
            {topBattle.map((card) => (
              <BigTile key={card.id} card={card} points={histories[card.id]} />
            ))}
          </Carousel>
        )}
      </section>


      <section className="rank-section">
        <div className="section-head accent-price">
          <h2 className="section-head-title">
            高額カード（サポート） <small>平均取引価格の高い順</small>
          </h2>
          <Link href="/cards?card_type=support&sort=price_desc" className="section-more">
            すべて見る
          </Link>
        </div>
        {topSupport.length === 0 ? (
          <div className="empty">サポートカードの価格データがまだありません。</div>
        ) : (
          <Carousel variant="snap-one">
            {topSupport.map((card) => (
              <BigTile key={card.id} card={card} points={histories[card.id]} />
            ))}
          </Carousel>
        )}
      </section>


      <RankCarousel
        title="値上がり"
        note="前日比"
        accent="up"
        moreHref="/cards?sort=change_desc"
        cards={gainers}
        emptyText="前日比を出すには2日分のデータが必要です。"
        render={(c) => <RankPrice label="現在価格" price={c.average_price} ratio={c.diff_ratio} />}
      />

      <RankCarousel
        title="値下がり"
        note="前日比"
        accent="down"
        moreHref="/cards?sort=change_asc"
        cards={losers}
        emptyText="前日比を出すには2日分のデータが必要です。"
        render={(c) => <RankPrice label="現在価格" price={c.average_price} ratio={c.diff_ratio} />}
      />

      {overall.length > 0 ? (
        <section className="rank-section">
          <div className="section-head accent-price">
            <h2 className="section-head-title">
              総合ランキング <small>平均取引価格の高い順</small>
            </h2>
            <Link href="/cards?sort=price_desc" className="section-more">
              すべて見る
            </Link>
          </div>
          <div className="rank-list">
            {overall.map((card, i) => (
              <RankRow key={card.id} card={card} no={i + 1} />
            ))}
          </div>
        </section>
      ) : null}

      <div className="home-note">
        取引価格は Yahoo!フリマ の出品を毎日追跡して記録しています。
        追跡を始めた日より前の履歴は取得できないため、実用的な相場になるまで1〜2週間かかります。
      </div>
    </>
  );
}
