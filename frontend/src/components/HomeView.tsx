import Link from "next/link";
import { num, yen } from "@/lib/format";
import type { CardSummary } from "@/lib/types";
import { CardArt, isLandscape } from "@/components/CardThumb";
import { Carousel } from "@/components/Carousel";

const cardHref = (card: CardSummary) =>
  `/cards/${encodeURIComponent(card.card_id ?? card.konami_image_key)}`;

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
  notice?: React.ReactNode;
}) {
  const priceLabel = (c: CardSummary) =>
    c.average_price !== null ? "現在価格" : "販売中の最安";
  const priceOf = (c: CardSummary) => c.average_price ?? c.lowest_asking_price;

  return (
    <>
      <section className="hero">
        <div className="hero-body">
          <span className="hero-badge">
            <span className="hero-badge-dot" />
            毎日更新中
          </span>
          {/* 語の途中で改行されないよう、意味の切れ目ごとに inline-block で包む */}
          <h1 className="hero-title">
            <span className="phrase">フリマの実売データでわかる！</span>
            <span className="phrase">
              <span className="flame">バトスラ</span>最新相場
            </span>
          </h1>
          <p className="hero-sub">
            <span className="phrase">値上がり・値下がりと最新の取引価格を、</span>
            <span className="phrase">{num(total)}枚のカード別に毎日更新しています。</span>
          </p>
          <Link href="/cards" className="hero-cta">
            カードを探す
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

      <RankCarousel
        title="高額カード（バトル）"
        note="平均取引価格 ／ 成約が無いカードは販売中の最安"
        accent="price"
        moreHref="/cards?card_type=battle&sort=price_desc"
        cards={topBattle}
        emptyText="価格データがまだありません。"
        render={(c) => (
          <RankPrice label={priceLabel(c)} price={priceOf(c)} ratio={c.diff_ratio} />
        )}
      />

      <RankCarousel
        title="高額カード（サポート）"
        note="平均取引価格 ／ 成約が無いカードは販売中の最安"
        accent="price"
        moreHref="/cards?card_type=support&sort=price_desc"
        cards={topSupport}
        emptyText="サポートカードの価格データがまだありません。"
        render={(c) => (
          <RankPrice label={priceLabel(c)} price={priceOf(c)} ratio={c.diff_ratio} />
        )}
      />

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

      <div className="home-note">
        取引価格は Yahoo!フリマ の出品を毎日追跡して記録しています。
        追跡を始めた日より前の履歴は取得できないため、実用的な相場になるまで1〜2週間かかります。
      </div>
    </>
  );
}
