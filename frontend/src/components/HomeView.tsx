import Link from "next/link";
import { basisLabel, num, yen } from "@/lib/format";
import type { CardSummary, PricePoint, ShopPricePoint } from "@/lib/types";
import { effectivePrice } from "@/lib/effectivePrice";
import { BigTile, cardHref, shownCondition } from "@/components/BigTile";
import { AutoMarquee } from "@/components/AutoMarquee";
import { CardArt } from "@/components/CardThumb";
import { isLandscape } from "@/lib/cardImage";
import { Carousel } from "@/components/Carousel";

const CARD_TYPE_LABEL: Record<string, string> = { battle: "バトル", support: "サポート" };

/** 表に出す相場。BigTile.effectivePrice と同じ基準
 *（サポートはショップ参考価格優先、バトルはフリマ優先）。 */
const priceOf = effectivePrice;

function change7(card: CardSummary): number | null {
  return shownCondition(card)?.change_7d_amount ?? null;
}

/**
 * 並びの最後に置く「すべて見る」。
 *
 * 5枚で止まるので、続きがあることが分かるように6枚目として置く。
 * 隣のカードと同じ大きさにして、並びから浮かないようにしている。
 *
 * 総合カードランキングの並びには置かない。タイルにグラフが入っていて背が高く、
 * 文字だけの箱が1枚ぶんの場所を取ってしまうため。見出しの右の
 * 「すべて見る」だけで足りる。
 */
function MoreTile({ href }: { href: string }) {
  return (
    <Link href={href} className="rank-tile more-tile">
      <div className="more-box">
        <span className="more-box-text">
          すべて見る
          <span aria-hidden="true"> →</span>
        </span>
      </div>
    </Link>
  );
}

/** 「現在価格」＋変動率。枠が146pxしかないので、ここは率だけにする。 */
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

          <MoreTile href={moreHref} />
        </Carousel>
      )}
    </section>
  );
}

/** 1行ぶんの縦ランキング。画像・名前・価格・前日比・7日前を並べる。 */
function RankRow({ card, no }: { card: CardSummary; no: number }) {
  const price = priceOf(card);
  const amount = card.diff_amount;
  const moved = amount != null && amount !== 0;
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
            <span className={`rank-row-delta ${amount > 0 ? "diff-up" : "diff-down"}`}>
              （{amount > 0 ? "+" : ""}
              {yen(amount)}
              {card.diff_ratio != null ? (
                <>
                  {" "}
                  {card.diff_ratio > 0 ? "+" : ""}
                  {card.diff_ratio.toFixed(1)}%
                </>
              ) : null}
              ）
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
  batchLabel,
  batchDate,
  topBattle,
  topSupport,
  gainers,
  losers,
  parallels,
  overall,
  histories,
  shopHistories,
  notice,
}: {
  total: number;
  totalAsking: number;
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
  /** カードID → ショップ参考価格の推移。フリマの実績が無いタイルのグラフに使う */
  shopHistories: Record<number, ShopPricePoint[]>;
  notice?: React.ReactNode;
}) {

  return (
    <>
      <section className="hero">
        {/* 見出しは画像。中の文字は検索にも読み上げにも渡らないので、
            同じ内容の h1 を字だけ置いて画面からは隠している。 */}
        <h1 className="visually-hidden">
          鬼滅の刃 日輪バトルスラッシュのカード相場（バトスラ相場）。
          フリマの実売データで分かる、売れた値段で見るリアルな相場情報。
          値上がり・値下がりと販売中の平均を、カード別に毎日更新しています。
        </h1>
        {/* 横長の帯として上に置く。下にあった特長の行（アイコン3つ）は
            切り落としてあり、元の1枚はSNS共有用（og.jpg）に残している */}
        <picture className="hero-banner-wrap">
          <source srcSet="/hero.webp" type="image/webp" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            className="hero-banner"
            src="/hero.jpg"
            alt=""
            width={1536}
            height={575}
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
            {/* 最終更新の日時は、枠の見た目はそのまま、触れたときに出す */}
            <div className="hero-stat-value small" title={batchDate ? `最終更新 ${batchDate}` : undefined}>
              {batchLabel}
            </div>
            <div className="hero-stat-label">更新状態</div>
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
          {/* 自動で流れる演出はユーザー要望で必須。ただし以前のMarqueeは
              毎フレームJSでscrollLeftを動かしており、画像の読み込みと
              メインスレッドを取り合って重い・カクつく原因になっていた。
              CSSのtransformアニメーション（コンポジタ側で動く）に作り直し、
              JSのループを無くした（2026-10-02）。中身を2つ並べて、
              1つぶん(-50%)動いたところで元の位置に見えるようにループさせる。
              引き換えに、指で掴んで動かす操作は無くなった（タップで開くのは可能）。
              2026-11-16: AutoMarquee で、ふだんは CSS のまま流し、指で横に動かしたときだけ JS で動かす形にした
              （アイカツと同じ）。離したらその位置から CSS で流れ直す。 */}
          <AutoMarquee seconds={32}>
              {[0, 1].map((copy) => (
                <div
                  key={copy}
                  className="auto-marquee-copy"
                  aria-hidden={copy === 1 ? true : undefined}
                >
                  {parallels.map((card) => (
                    <Link key={card.id} href={cardHref(card)} className="flow-tile">
                      <CardArt card={card} showChips={false} />
                      <span className="flow-tile-price">{yen(priceOf(card))}</span>
                    </Link>
                  ))}
                </div>
              ))}
          </AutoMarquee>
        </section>
      ) : null}

      <section className="rank-section">
        <div className="section-head accent-price">
          <h2 className="section-head-title">
            総合カードランキング（バトル） <small>販売中の平均の高い順</small>
          </h2>
          <Link href="/ranking?type=battle" className="section-more">
            すべて見る
          </Link>
        </div>
        {topBattle.length === 0 ? (
          <div className="empty">価格データがまだありません。</div>
        ) : (
          <Carousel variant="snap-one">
            {topBattle.map((card) => (
              <BigTile
                key={card.id}
                card={card}
                points={histories[card.id]}
                shopPoints={shopHistories[card.id]}
              />
            ))}
          </Carousel>
        )}
      </section>


      <section className="rank-section">
        <div className="section-head accent-price">
          <h2 className="section-head-title">
            総合カードランキング（サポート） <small>販売中の平均の高い順</small>
          </h2>
          <Link href="/ranking?type=support" className="section-more">
            すべて見る
          </Link>
        </div>
        {topSupport.length === 0 ? (
          <div className="empty">サポートカードの価格データがまだありません。</div>
        ) : (
          <Carousel variant="snap-one">
            {topSupport.map((card) => (
              <BigTile
                key={card.id}
                card={card}
                points={histories[card.id]}
                shopPoints={shopHistories[card.id]}
              />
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
        render={(c) => (
          <RankPrice label={basisLabel(c.display_basis)} price={c.display_price} ratio={c.diff_ratio} />
        )}
      />

      <RankCarousel
        title="値下がり"
        note="前日比"
        accent="down"
        moreHref="/cards?sort=change_asc"
        cards={losers}
        emptyText="前日比を出すには2日分のデータが必要です。"
        render={(c) => (
          <RankPrice label={basisLabel(c.display_basis)} price={c.display_price} ratio={c.diff_ratio} />
        )}
      />

      {overall.length > 0 ? (
        <section className="rank-section">
          <div className="section-head accent-price">
            <h2 className="section-head-title">
              総合ランキング <small>販売中の平均の高い順</small>
            </h2>
            <Link href="/ranking" className="section-more">
              すべて見る
            </Link>
          </div>
          <div className="rank-list">
            {overall.map((card, i) => (
              <RankRow key={card.id} card={card} no={i + 1} />
            ))}
            {/* 6行目は続きへの入口。5枚で止まると、ここで終わりだと思われる */}
            <Link href="/ranking" className="rank-row-item rank-row-more">
              すべて見る
              <span aria-hidden="true">→</span>
            </Link>
          </div>
        </section>
      ) : null}
    </>
  );
}
