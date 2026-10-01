import type { Metadata } from "next";
import Link from "next/link";
import { fetchCard, fetchPriceHistory, fetchSales, fetchShopPriceHistory } from "@/lib/api";
import {
  basisLabel,
  CARD_TYPE_LABEL,
  dateLabel,
  dayLabel,
  mercariSearchUrl,
  yahooSearchUrl,
  num,
  pickCondition,
  searchKeyword,
  yen,
} from "@/lib/format";
import { SITE } from "@/lib/site";
import type { CardSummary, PriceHistoryResponse, SalesResponse } from "@/lib/types";
import { isLandscape } from "@/lib/cardImage";
import { CardArtFlip } from "@/components/CardArtFlip";
import { DiffCell, MiniChange } from "@/components/Badges";
import { PriceSection } from "@/components/PriceSection";
import { ShopPriceChart } from "@/components/ShopPriceChart";
import { ConditionTabs } from "@/components/ConditionTabs";
import { SalesTable } from "@/components/SalesTable";
import { ErrorBox } from "@/components/ErrorBox";
import { OwnStepper } from "@/components/OwnStepper";

export const dynamic = "force-dynamic";

/** 検索結果に出すタイトルと説明。カードごとに変える。 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const res = await fetchCard(id);
  const card = res.data;
  if (!card) return { title: `カード | ${SITE.name}` };

  const bits = [card.rarity, card.is_parallel ? "パラレル" : null, card.card_id].filter(Boolean);
  const name = card.name ?? card.card_id ?? "カード";
  // 検索されるのはカード名なので先頭に置く。そのうしろにゲーム名を足して、
  // 「鬼滅の刃 ○○ 相場」のような打ち方にも引っかかるようにする。
  // 屋号は og:site_name で伝わるので、題名には入れない（長くなるだけ）。
  const title = `${name}（${bits.join(" ")}）の相場・価格推移｜${SITE.game}`;
  const price = card.display_price;
  const description = price
    ? `${SITE.game}「${name}」（${bits.join(" ")}）の${basisLabel(card.display_basis)}は`
      + `${price.toLocaleString("ja-JP")}円。`
      + "Yahoo!フリマの出品を毎日記録し、値動きをグラフで見られます。"
    : `${SITE.game}「${name}」（${bits.join(" ")}）の相場と値動き。`
      + "Yahoo!フリマの出品を毎日記録しています。";

  return {
    title,
    description,
    alternates: { canonical: `/cards/${encodeURIComponent(card.card_id ?? id)}` },
    openGraph: {
      title,
      description,
      type: "article",
      images: card.image_front_url
        ? [{ url: `/img/cards/${card.konami_image_key}/front-large.webp` }]
        : undefined,
    },
  };
}


const RANGES: [string, string][] = [
  ["7d", "7日"],
  ["30d", "30日"],
  ["90d", "90日"],
  ["all", "全期間"],
];

// 状態が混ざると相場がぶれるので、既定は「美品」を見せる
const CONDITIONS: [string, string][] = [
  ["mint", "美品"],
  ["damaged", "傷あり"],
  ["all", "すべて"],
];

type SearchParams = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

/**
 * ショップの販売価格の枠。相場ではなく店の定価なので、店名・在庫・店へのリンクを添える。
 * フリマの相場・順位・グラフ・値上がり率には混ぜない。
 *
 * 置き場所は2つ。同じ中身を2回描いて、CSS でどちらか一方だけを見せる。
 *   aside … PC幅（820px以上）。価格パネルの右端。パネルの高さは変えない
 *   below … それより狭いとき。グラフのすぐ下。パネルが狭くて並べると崩れるため
 */
function ShopRef({
  shop,
  variant,
}: {
  shop: NonNullable<CardSummary["shop_price"]>;
  variant: "aside" | "below";
}) {
  const logo = shop.logo ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img className="shop-ref-logo" src={shop.logo} alt="" width={36} height={36} />
  ) : null;
  return (
    <div className={`shop-ref shop-ref-${variant}`}>
      <div className="shop-ref-info">
        <div className="shop-ref-head">
          {logo}
          <span className="shop-ref-label">ショップ参考価格</span>
        </div>
        <div className="shop-ref-price">{yen(shop.price)}</div>
        <div className="shop-ref-note">
          {shop.shop}の販売価格
          {shop.stock !== null ? `（在庫${shop.stock}）` : ""}
        </div>
      </div>
      {shop.url ? (
        <a
          className="shop-ref-btn"
          href={shop.url}
          target="_blank"
          rel="noopener noreferrer nofollow"
          aria-label={`${shop.shop}の商品ページを開く`}
        >
          店で見る
          <span aria-hidden="true"> ↗</span>
        </a>
      ) : null}
    </div>
  );
}

export default async function CardDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const range = RANGES.some(([r]) => r === first(sp.range)) ? first(sp.range) : "30d";
  const condition = CONDITIONS.some(([c]) => c === first(sp.condition))
    ? first(sp.condition)
    : "mint";

  const cardRes = await fetchCard(id);
  if (!cardRes.ok) {
    return (
      <>
        <Link href="/cards" className="backlink">
          ← カード一覧
        </Link>
        <ErrorBox error={cardRes.error} />
      </>
    );
  }
  const card = cardRes.data;

  const [pricesRes, salesRes, shopHistoryRes] = await Promise.all([
    // 期間の絞り込みはブラウザ側で行うので、ここでは全期間をまとめて取る。
    // 1カードの履歴は日数ぶんしかなく軽いため、都度サーバーへ行くより速い。
    fetchPriceHistory(id, { range: "all", source: "yahoo_flea", condition }),
    // 内訳の表は画面側で絞り込むので、状態を限定せずまとめて取る。
    // 除外したものは持ってこない（何を落としたかが集計のやり方を明かすため）
    fetchSales(id, { include_excluded: false, limit: 200, source: "yahoo_flea" }),
    // ショップ参考価格の推移（フルアヘッド専用グラフ）。値が無いカードでも
    // 問い合わせ自体は軽いので、条件を絞らずまとめて取っておく
    fetchShopPriceHistory(id),
  ]);

  const points = pricesRes.data?.points ?? [];
  const latest = points.at(-1) ?? null;
  const sales = salesRes.data;
  const shopHistory = shopHistoryRes.data?.points ?? [];

  const current = pickCondition(card.conditions, condition);
  // 大きく出すのは販売中の平均。出品が3件に満たなければ売れた価格の平均。
  const shownPrice = current?.display_price ?? null;
  const hasPrice = shownPrice !== null;
  const bySold = current?.display_basis === "sold";

  // 「最安 / 最高」は販売中の出品から出す。成約の最安・最高は外れ値除去のあとの
  // 値で、いま買えるかどうかとは関係がないため。
  // 取ってきた時点で採用ぶんだけなので、ここでは状態だけで絞る。
  const openPrices = (sales?.items ?? [])
    .filter(
      (i) => i.listing_status === "open" && (condition === "all" || i.condition_grade === condition),
    )
    .map((i) => i.price);
  const askingLow = openPrices.length ? Math.min(...openPrices) : null;
  const askingHigh = openPrices.length ? Math.max(...openPrices) : null;

  // 判定に使った値はブラウザへ渡さない。表に出していなくても、
  // ページの中身として送れば読み取れてしまう
  const publicSales = (sales?.items ?? []).map(
    ({ is_adopted, exclusion_reason, match_score, ...rest }) => rest,
  );

  const keyword = searchKeyword(card);

  function href(next: { range?: string; condition?: string }) {
    const q = new URLSearchParams();
    q.set("range", next.range ?? range);
    q.set("condition", next.condition ?? condition);
    return `/cards/${encodeURIComponent(id)}?${q.toString()}`;
  }

  // 検索エンジンに読ませる、このカードだけの要約文（D3, 2026-10-01）。
  // 60枚ぶんの入口がほぼ同じ文面だと内容の薄いページの集まりに見えるため、
  // 実際のデータ（金額・値動き・件数）から毎回違う文章になるようにする。
  const summaryName = card.name ?? card.card_id ?? "このカード";
  const summaryType = CARD_TYPE_LABEL[card.card_type] ?? card.card_type;
  const summaryBits = [card.rarity, card.is_parallel ? "パラレル" : null].filter(Boolean).join("・");
  const summaryText = (() => {
    if (!hasPrice) {
      return `${summaryType}カード「${summaryName}」（${summaryBits || "通常版"}）は、`
        + "相場を算出できるだけの出品・取引データがまだ集まっていません。"
        + "Yahoo!フリマの出品を毎日追跡しているので、データが増え次第グラフに反映されます。";
    }
    const changeBits: string[] = [];
    if (current?.change_7d_ratio) {
      changeBits.push(`過去7日で${current.change_7d_ratio > 0 ? "+" : ""}${current.change_7d_ratio.toFixed(1)}%`);
    }
    if (current?.change_30d_ratio) {
      changeBits.push(`過去30日で${current.change_30d_ratio > 0 ? "+" : ""}${current.change_30d_ratio.toFixed(1)}%`);
    }
    const changeText = changeBits.length ? `${changeBits.join("、")}の値動きです。` : "";
    const countLabel = bySold ? "取引" : "出品";
    const count = (bySold ? current?.sample_count : current?.asking_count) ?? 0;
    return `${summaryType}カード「${summaryName}」（${summaryBits || "通常版"}）の${basisLabel(current?.display_basis)}は`
      + `${shownPrice!.toLocaleString("ja-JP")}円前後。${changeText}`
      + `Yahoo!フリマの${countLabel}データ${count}件をもとに算出しています。`;
  })();

  return (
    <>
      {/* 検索エンジンに階層を伝える。相場は「当サイトが売っている値段」では
          ないので、商品や在庫の構造化データ（Product/Offer）は入れない。
          入れると販売者だと誤解され、規約違反になりうる。 */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: [
              { "@type": "ListItem", position: 1, name: "ホーム", item: SITE.url },
              { "@type": "ListItem", position: 2, name: "カード", item: `${SITE.url}/cards` },
              {
                "@type": "ListItem",
                position: 3,
                name: card.name ?? card.card_id ?? "カード",
              },
            ],
          }),
        }}
      />

      <Link href="/cards" className="backlink">
        ← カード一覧
      </Link>

      {/*
        スマホは「名前 → 画像 → 相場 → グラフ」の順で読ませたいので、
        名前を画像と別の要素にしてある。
        PCでは画像を左に置き、名前と中身を右列に積む（CSSの grid-row で入れ替える）。
      */}
      <div className={`detail-hero ${isLandscape(card) ? "landscape-hero" : ""}`}>
        <div className="detail-head">
          <div className="detail-head-main">
            <h1 className="page-title" style={{ marginTop: 0 }}>
              {card.name ?? "（名称未入力）"}
            </h1>
            <div className="chip-row">
              <span className="badge mono">{card.card_id ?? "ID未設定"}</span>
              {card.rarity ? (
                <span className={`badge ${card.rarity === "UR" ? "badge-ur" : ""}`}>
                  {card.rarity}
                </span>
              ) : null}
              {card.is_parallel ? <span className="badge badge-parallel">パラレル</span> : null}
              <span className="badge">{CARD_TYPE_LABEL[card.card_type] ?? card.card_type}</span>
              {card.battle_type ? <span className="badge">{card.battle_type}</span> : null}
              {card.series ? <span className="badge">{card.series}</span> : null}
            </div>
          </div>
          {/* 持っているかどうかは名前の横。カードを開いた最初の位置で押せる */}
          <OwnStepper cardKey={card.card_id ?? card.konami_image_key} />
        </div>

        <div className="detail-art-col">
          <CardArtFlip card={card} />
        </div>

        {/* 値動きを見てから買いに行く流れなので、グラフのすぐ上に置く。
            メルカリは個別の出品を追いかけていないので、飛べるのは検索結果まで。 */}
        <div className="buy-row">
          {SITE.mercariAffiliateId ? (
            <a
              className="buy-btn mercari"
              href={mercariSearchUrl(keyword, SITE.mercariAffiliateId)}
              target="_blank"
              rel="sponsored nofollow noreferrer"
            >
              メルカリで探す
            </a>
          ) : null}
          <a
            className="buy-btn yahoo"
            href={yahooSearchUrl(keyword)}
            target="_blank"
            rel="noreferrer"
          >
            フリマで探す
          </a>
        </div>

        <div className="detail-price">
          {/* 状態の切り替え。美品と傷ありで相場は別に集計している */}
          <ConditionTabs cardId={id} range={range} options={CONDITIONS} current={condition} />

          <div className={`panel ${card.shop_price ? "has-shop" : ""}`}>
            <div className="price-main">
            {/* 状態はすぐ上のタブで示しているので、ここでは繰り返さない */}
            <div className="stat-label">{basisLabel(current?.display_basis)}</div>
            <div className={`price-hero ${hasPrice ? "" : "no-data"}`}>{hasPrice ? yen(shownPrice) : "データ無"}</div>
            {current?.display_date ? (
              <div className="price-asof">
                {dayLabel(current.display_date)}時点の相場（本日は出品・取引が不足）
              </div>
            ) : null}

            <div style={{ marginTop: 8 }} className="chip-row">
              {hasPrice && current ? (
                <DiffCell
                  amount={current.diff_amount}
                  ratio={current.diff_ratio}
                  label={current.diff_label}
                />
              ) : null}
            </div>

            {hasPrice ? (
              <div className="stat-mini-row">
                <div className="stat-mini-item">
                  <span className="stat-mini-label">{bySold ? "取引件数" : "出品数"}</span>
                  <span className="stat-mini-value">
                    {num((bySold ? current?.sample_count : current?.asking_count) ?? 0)}件
                  </span>
                </div>
                <div className="stat-mini-item">
                  <span className="stat-mini-label">7日間</span>
                  <MiniChange
                    amount={current?.change_7d_amount ?? null}
                    ratio={current?.change_7d_ratio ?? null}
                  />
                </div>
                <div className="stat-mini-item">
                  <span className="stat-mini-label">30日間</span>
                  <MiniChange
                    amount={current?.change_30d_amount ?? null}
                    ratio={current?.change_30d_ratio ?? null}
                  />
                </div>
              </div>
            ) : null}

            {bySold ? (
              <div className="stat-note" style={{ marginTop: 10 }}>
                販売中の出品が3件未満のため、売れた価格の平均を表示
              </div>
            ) : null}
            {!hasPrice ? (
              <div className="stat-note" style={{ marginTop: 10 }}>
                {current?.asking_count
                  ? `出品中 ${current.asking_count}件（相場の表示は3件以上から）`
                  : "現在1件も出品されていません"}
              </div>
            ) : null}
            </div>

            {/* PC幅だけ、パネルの右端に置く（狭いときは CSS で隠れ、グラフの下に出る） */}
            {card.shop_price ? <ShopRef shop={card.shop_price} variant="aside" /> : null}
          </div>

        </div>

        {/* グラフは独立させる。スマホでは [画像｜価格] の下に全幅で置き、
            カードとグラフが1画面に収まるようにするため。 */}
        <div className="detail-chart">
          <PriceSection points={points} initialRange={range} error={pricesRes.error} />

          {/* PC幅ではパネルの右端に出す（下の aside）。狭い画面では、パネルの外・グラフのすぐ下 */}
          {card.shop_price ? <ShopRef shop={card.shop_price} variant="below" /> : null}
        </div>
      </div>

      <p className="card-summary-text">{summaryText}</p>

      {/* 主役は上の金額とグラフ。細かい数字は必要な人だけ開けばよい */}
      <details className="more">
        <summary>
          詳細 <small>{CONDITIONS.find(([c]) => c === condition)?.[1]}</small>
        </summary>
        <div className="detail-cols">
        <div className="panel">
          <dl className="kv">
            {(current?.average_price ?? null) !== null ? (
              <>
                <dt>取引の平均</dt>
                <dd>{yen(current?.average_price ?? null)}</dd>
                <dt>取引の中央値</dt>
                <dd>{yen(current?.median_price ?? null)}</dd>
                {/* 集計期間と除外の件数は出さない。何日ぶんを何件落として
                    出した数字かが分かると、集計のやり方を組み立て直せてしまう。
                    もとにした件数は上の「データ数」で示している。 */}
                <dt>取引件数</dt>
                <dd>{num(current?.sample_count ?? 0)}件</dd>
              </>
            ) : null}
            <dt>販売中の最安 / 最高</dt>
            <dd>
              {askingLow !== null ? (
                <>
                  {yen(askingLow)} / {yen(askingHigh)}
                  <span className="faint" style={{ fontWeight: 500 }}>
                    {" "}
                    / {openPrices.length}件
                  </span>
                </>
              ) : (
                "—"
              )}
            </dd>
            {/* 駿河屋（Phase 3）は未実装。値が入るまで行ごと出さない */}
            {card.surugaya_buy_price !== null ? (
              <>
                <dt>駿河屋 買取</dt>
                <dd>{yen(card.surugaya_buy_price)}</dd>
              </>
            ) : null}
            <dt>集計日</dt>
            <dd>{dayLabel(card.price_date)}</dd>
          </dl>
        </div>

        {/* 状態ごとの比較 */}
        <div className="panel">
          <div className="stat-label">状態別の比較</div>
          <dl className="kv" style={{ marginTop: 8 }}>
            {card.conditions
              .filter((c) => c.grade !== "all")
              .map((c) => (
                <div key={c.grade} style={{ display: "contents" }}>
                  <dt>{c.label}</dt>
                  <dd>
                    {c.median_price !== null
                      ? yen(c.median_price)
                      : c.lowest_asking_price !== null
                        ? `${yen(c.lowest_asking_price)}`
                        : "—"}
                    <span className="faint" style={{ fontWeight: 500 }}>
                      {c.median_price !== null
                        ? ` / 取引${c.sample_count}件`
                        : c.asking_count
                          ? ` / 出品${c.asking_count}件`
                          : ""}
                    </span>
                  </dd>
                </div>
              ))}
          </dl>
        </div>
      </div>

      {/* ショップ参考価格の推移。フリマの成約が少ないカード（R・C）ほど
          店の定価が頼りになるが、いまはまだ日数ぶんしかデータが無いことが多いので
          詳細を開いた人だけに見せる。shop_prices が積み上がるほど線が伸びる */}
      {card.shop_price && shopHistory.length > 0 ? (
        <div className="panel" style={{ marginTop: 12 }}>
          <div className="stat-label">{card.shop_price.shop}の価格推移</div>
          <ShopPriceChart points={shopHistory} shopLabel={card.shop_price.shop} />
        </div>
      ) : null}
      </details>

      <h2 className="section-title">
        出品・取引の内訳 <small>相場の根拠</small>
      </h2>


      {salesRes.error ? (
        <ErrorBox error={salesRes.error} />
      ) : publicSales.length === 0 ? (
        <div className="empty">この カードの出品はまだ見つかっていません。</div>
      ) : (
        <SalesTable items={publicSales} />
      )}

      <p className="faint" style={{ fontSize: 11.5, marginTop: 14 }}>
        「美品」は新品・未使用に近い・目立った傷や汚れなし、「傷あり」はやや傷や汚れあり以降です。
        <br />
        初回登録 {dateLabel(card.first_seen_at)} / 最終確認 {dateLabel(card.last_seen_at)}
        {card.official_url ? (
          <>
            {" · "}
            <a href={card.official_url} target="_blank" rel="noreferrer">
              公式カードリスト
            </a>
          </>
        ) : null}
      </p>
    </>
  );
}
