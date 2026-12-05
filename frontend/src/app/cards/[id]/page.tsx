import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  fetchAllCards,
  fetchCard,
  fetchPriceHistory,
  fetchSales,
  fetchShopPriceHistory,
  type ApiResult,
} from "@/lib/api";
import {
  basisLabel,
  CARD_TYPE_LABEL,
  mercariSearchUrl,
  yahooSearchUrl,
  searchKeyword,
  yen,
} from "@/lib/format";
import { SITE, indexableCard } from "@/lib/site";
import type { CardSummary, PriceHistoryResponse, SalesResponse, ShopPricePoint } from "@/lib/types";
import { isLandscape } from "@/lib/cardImage";
import { CardArtFlip } from "@/components/CardArtFlip";
import { Suspense } from "react";
import { ShopPriceSection } from "@/components/ShopPriceSection";
import { DetailPrice, DetailPriceFromUrl, type HistoryByCondition } from "@/components/DetailPrice";
import { SalesTable } from "@/components/SalesTable";
import { OwnStepper } from "@/components/OwnStepper";
import { ProtectionGoods } from "@/components/ProtectionGoods";
import { ParallelStrip, pickParallels } from "@/components/ParallelStrip";
import { CardAbout } from "@/components/CardAbout";

// 毎日の更新のあとに1回だけ作り、あとは作り置きを出す（docs/03_todo.md の F2）。
// 初めて開かれたカードはそのとき作って保存し、以後は作り置きを出す。
// 状態・期間の切り替え（?condition= / ?range=）はブラウザ側（DetailPrice）で行う。
export const dynamic = "force-static";
export const revalidate = false;
export const dynamicParams = false;

// 全カードのページをビルド（静的書き出し）のときに作る。Cloudflare Pages には作り置きのファイルしか無いので、
// ここで作らなかったカードは 404 になる。DBにつながらないときは書き出しごと失敗させ、前の日のサイトを残す
// 帯に流すパラレル（2026-11-26〜）。全カードのページで同じなので、書き出しの間に1回だけ読む
let parallelsOnce: Promise<CardSummary[]> | null = null;
function stripParallels(): Promise<CardSummary[]> {
  parallelsOnce ??= allCards().then(pickParallels);
  return parallelsOnce;
}

// 全カードの一覧も、書き出しの間に1回だけ読む（「このカードについて」で、同じキャラの
// 別カード・弾の中の順位を出すのに使う。ページごとに問い合わせない）
let allCardsOnce: Promise<CardSummary[]> | null = null;
function allCards(): Promise<CardSummary[]> {
  allCardsOnce ??= fetchAllCards({ sort: "card_id" }).then((r) => {
    if (!r.ok) throw new Error(`カード一覧が取れない: ${r.error}`);
    return r.data;
  });
  return allCardsOnce;
}

export async function generateStaticParams() {
  const res = await fetchAllCards({ sort: "card_id" });
  if (!res.ok) throw new Error(`カード一覧が取れない: ${res.error}`);
  return res.data.map((card) => ({ id: String(card.card_id ?? card.konami_image_key) }));
}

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
    // 審査中（REVIEW_MODE）は、フリマの相場が無いカードを検索に出さない。リンクはたどってよい
    ...(indexableCard(card) ? {} : { robots: { index: false, follow: true } }),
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
  history,
}: {
  shop: NonNullable<CardSummary["shop_price"]>;
  variant: "aside" | "below";
  /** 価格推移。無ければ「価格推移」の開閉自体を出さない */
  history: ShopPricePoint[];
}) {
  const logo = shop.logo ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img className="shop-ref-logo" src={shop.logo} alt="" width={36} height={36} />
  ) : null;
  const soldOut = shop.stock === 0;
  return (
    <div className={`shop-ref shop-ref-${variant}${soldOut ? " shop-ref-soldout" : ""}`}>
      <div className="shop-ref-info">
        <div className="shop-ref-head">
          {logo}
          <span className="shop-ref-label">ショップ参考価格</span>
          {soldOut ? <span className="shop-ref-soldout-chip">在庫なし</span> : null}
        </div>
        <div className="shop-ref-price">{yen(shop.price)}</div>
        <div className="shop-ref-note">
          {shop.shop}の{soldOut ? "参考価格（在庫なし）" : "販売価格"}
          {!soldOut && shop.stock !== null ? `（在庫${shop.stock}）` : ""}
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
      {/* 価格推移は金額・ボタンの下に、箱の幅いっぱいで出す（2026-11-11、
          ユーザー指摘「横幅狭いから広くして」。金額の列の中だと、横の
          「店で見る」ぶん幅を取られて半分ほどしか無かった） */}
      {history.length > 0 ? (
        <details className="shop-ref-history">
          <summary>価格推移</summary>
          <ShopPriceSection points={history} shopLabel={shop.shop} />
        </details>
      ) : null}
    </div>
  );
}

export default async function CardDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id: rawId } = await params;
  // 作り置きのときは URL の符号化（%E3...）のまま来ることがあるので戻す
  const id = decodeURIComponent(rawId);

  const cardRes = await fetchCard(id);
  if (!cardRes.ok) {
    // 無いカードは「見つかりません」。DBに繋がらないなどの失敗は例外にして、
    // エラー表示のページを作り置きしない（前の日の作り置きが出続ける）
    if (cardRes.missing) notFound();
    throw new Error(cardRes.error);
  }
  const card = cardRes.data;

  const parallels = await stripParallels();
  const everyCard = await allCards();

  const [mintRes, damagedRes, allRes, salesRes, shopHistoryRes] = await Promise.all([
    // 期間・状態の切り替えはブラウザ側で行うので、3つの状態の全期間をまとめて取る。
    // 1カードの履歴は日数ぶんしかなく軽い
    fetchPriceHistory(id, { range: "all", source: "yahoo_flea", condition: "mint" }),
    fetchPriceHistory(id, { range: "all", source: "yahoo_flea", condition: "damaged" }),
    fetchPriceHistory(id, { range: "all", source: "yahoo_flea", condition: "all" }),
    // 内訳の表は画面側で絞り込むので、状態を限定せずまとめて取る。
    // 除外したものは持ってこない（何を落としたかが集計のやり方を明かすため）
    fetchSales(id, { include_excluded: false, limit: 200, source: "yahoo_flea" }),
    // ショップ参考価格の推移（フルアヘッド専用グラフ）。値が無いカードでも
    // 問い合わせ自体は軽いので、条件を絞らずまとめて取っておく
    fetchShopPriceHistory(id),
  ]);

  // 記録が無いだけなら空として扱う。取れなかったときは例外（作り置きを更新しない）
  function okOrEmpty<T>(res: ApiResult<T>): T | null {
    if (res.ok) return res.data;
    if (res.missing) return null;
    throw new Error(res.error);
  }
  const histories: HistoryByCondition = {
    mint: { points: okOrEmpty(mintRes)?.points ?? [], error: null },
    damaged: { points: okOrEmpty(damagedRes)?.points ?? [], error: null },
    all: { points: okOrEmpty(allRes)?.points ?? [], error: null },
  };
  const sales = okOrEmpty(salesRes);
  const shopHistory = okOrEmpty(shopHistoryRes)?.points ?? [];

  // 判定に使った値はブラウザへ渡さない。表に出していなくても、
  // ページの中身として送れば読み取れてしまう
  const publicSales = (sales?.items ?? []).map(
    ({ is_adopted, exclusion_reason, match_score, ...rest }) => rest,
  );

  const keyword = searchKeyword(card);

  const priceProps = {
    card,
    histories,
    shopAside: card.shop_price ? (
      <ShopRef shop={card.shop_price} variant="aside" history={shopHistory} />
    ) : null,
    shopBelow: card.shop_price ? (
      <ShopRef shop={card.shop_price} variant="below" history={shopHistory} />
    ) : null,
  };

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

      {/* 一番上に、流れるパラレルの帯（小さめ。2026-11-26、ユーザー指示） */}
      <ParallelStrip cards={parallels} compact />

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
                <span
                  className={`badge ${card.rarity === "UR" ? "badge-ur" : ""} ${card.rarity === "PR" ? "badge-pr" : ""}`}
                >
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

        {/* 作り置きのHTMLには「美品・30日」を入れておく。ブラウザで開くと
            URL の ?condition= / ?range= に合わせて切り替わる */}
        <Suspense fallback={<DetailPrice {...priceProps} />}>
          <DetailPriceFromUrl {...priceProps} />
        </Suspense>
      </div>

      {/* そのカードのデータから作った説明文（AdSense「有用性の低いコンテンツ」対策、2026-12-05） */}
      <CardAbout card={card} all={everyCard} />

      {/* 相場とグラフを見終わった直後、一番関心が高いタイミングで出す */}
      <ProtectionGoods />

      {/* 内訳の上にも同じ帯（ホームと同じ大きさ。2026-11-26、ユーザー指示） */}
      <ParallelStrip cards={parallels} />

      <h2 className="section-title">
        出品・取引の内訳 <small>相場の根拠</small>
      </h2>


      {publicSales.length === 0 ? (
        <div className="empty">この カードの出品はまだ見つかっていません。</div>
      ) : (
        <SalesTable items={publicSales} mercariUrl={mercariSearchUrl(keyword, SITE.mercariAffiliateId)} />
      )}

    </>
  );
}
