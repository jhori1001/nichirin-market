"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo } from "react";
import { effectivePrice } from "@/lib/effectivePrice";
import { CONDITION_LABEL, num, pickCondition, yen } from "@/lib/format";
import type { CardSummary } from "@/lib/types";
import { CardArt } from "@/components/CardThumb";

/**
 * カード一覧の中身（絞り込み・並び替え・ページ送り）。
 *
 * 2026-11-04 まではURLの条件ごとにサーバーがDBへ問い合わせて作っていたが、
 * 見に来た人やロボットが来るたびにDB（Neon）が起こされて料金がかかるため、
 * ページは毎日の更新のあとに1回だけ作り、全カードを渡しておいて、
 * 絞り込みと並び替えはここ（ブラウザ側）でやる形にした。
 * 並び方は以前のSQL（lib/queries.ts の getCards）と同じにしてある。
 */

const PER_PAGE = 60;

/** 一覧ではカードそのものを主役にする。細かい数字は詳細ページで見せる。 */
function CardTile({ card }: { card: CardSummary }) {
  // 状態が混ざると相場がぶれるので、一覧では「美品」の価格を出す。
  // 美品の出品が無いカードだけ「すべて」にフォールバックする。
  const mint = pickCondition(card.conditions, "mint");
  const all = pickCondition(card.conditions, "all");
  const shown = mint && mint.display_price !== null ? mint : all;

  // 出すのは販売中の平均。出品が3件に満たなければ売れた価格の平均。
  // 1〜2件の希望価格だけでは出さない（1人の強気な値段がそのまま相場に見えるため）
  const price = shown?.display_price ?? null;
  // 「すべて」は状態を絞っていないので、タイルには何も出さない
  const gradeLabel = shown && shown.grade !== "all" ? (CONDITION_LABEL[shown.grade] ?? "") : "";

  return (
    <Link href={cardHref(card)} className="card-tile">
      <CardArt card={card} />
      <div className="card-meta">
        <div className="card-name">{card.name ?? "（名称未入力）"}</div>
        {price !== null ? (
          <div className="card-price">
            <span className="card-price-label">{gradeLabel}</span>
            {yen(price)}
          </div>
        ) : card.shop_price ? (
          // フリマの相場が無いカードだけ。相場ではなく店の定価なので、控えめに店名を添える
          <div className="card-price shop">
            <span className="card-price-label">{card.shop_price.shop}</span>
            {yen(card.shop_price.price)}
          </div>
        ) : (
          <div className="card-price none">データ無</div>
        )}
      </div>
    </Link>
  );
}

function cardHref(card: CardSummary) {
  return `/cards/${encodeURIComponent(card.card_id ?? card.konami_image_key)}`;
}

/** 新しい弾が先、その中は番号順（以前のSQLの order by と同じ）。 */
function byCardId(a: CardSummary, b: CardSummary): number {
  if (a.card_id === null || b.card_id === null) {
    if (a.card_id === b.card_id) return a.konami_image_key.localeCompare(b.konami_image_key);
    return a.card_id === null ? 1 : -1;
  }
  const sa = a.card_id.slice(0, 3);
  const sb = b.card_id.slice(0, 3);
  if (sa !== sb) return sa < sb ? 1 : -1;
  if (a.card_id !== b.card_id) return a.card_id < b.card_id ? -1 : 1;
  return a.konami_image_key.localeCompare(b.konami_image_key);
}

const PRICE_SORTS = new Set(["price_desc", "price_asc", "change_desc", "change_asc", "buyback_desc"]);

function sortCards(cards: CardSummary[], sort: string): CardSummary[] {
  const list = [...cards];
  if (sort === "recent") {
    return list.sort((a, b) => Date.parse(b.first_seen_at) - Date.parse(a.first_seen_at));
  }
  list.sort(byCardId);
  if (!PRICE_SORTS.has(sort)) return list;

  const valueOf = (item: CardSummary): number | null => {
    if (sort === "price_desc" || sort === "price_asc") return effectivePrice(item);
    if (sort === "buyback_desc") return item.surugaya_buy_price;
    return item.diff_ratio;
  };
  const descending = sort.endsWith("_desc");
  // 安定ソート。値が同じなら番号順のまま
  return list.sort((a, b) => {
    const av = valueOf(a);
    const bv = valueOf(b);
    // 値なしは常に末尾へ
    if (av === null && bv === null) return 0;
    if (av === null) return 1;
    if (bv === null) return -1;
    return descending ? bv - av : av - bv;
  });
}

/** URLの条件で絞り込み・並び替え・ページを切る。 */
export function CardListFromUrl({ cards }: { cards: CardSummary[] }) {
  const params = useSearchParams();
  return <CardListView cards={cards} params={params} />;
}

export function CardListView({
  cards,
  params,
}: {
  cards: CardSummary[];
  /** 無いとき（作り置きのページそのもの）は条件なし・1ページ目 */
  params?: URLSearchParams | ReturnType<typeof useSearchParams> | null;
}) {
  const get = (key: string) => params?.get(key) ?? "";
  const q = get("q").toLowerCase();
  const rarity = get("rarity");
  const series = get("series");
  const cardType = get("card_type");
  const parallel = get("is_parallel");
  const sort = get("sort") || "card_id";
  const page = Math.max(1, Number(get("page")) || 1);

  const matched = useMemo(() => {
    const filtered = cards.filter((c) => {
      if (q && !(c.name ?? "").toLowerCase().includes(q) && !(c.card_id ?? "").toLowerCase().includes(q)) {
        return false;
      }
      if (rarity && c.rarity !== rarity) return false;
      if (series && c.series !== series) return false;
      if (cardType && c.card_type !== cardType) return false;
      if (parallel && String(c.is_parallel) !== parallel) return false;
      return true;
    });
    return sortCards(filtered, sort);
  }, [cards, q, rarity, series, cardType, parallel, sort]);

  const total = matched.length;
  const lastPage = Math.max(1, Math.ceil(total / PER_PAGE));
  const items = matched.slice((page - 1) * PER_PAGE, page * PER_PAGE);

  function pageHref(target: number) {
    const next = new URLSearchParams(params ? params.toString() : "");
    next.set("page", String(target));
    return `/cards?${next.toString()}`;
  }

  return (
    <>
      <p className="page-sub">{num(total)}枚 · タップすると相場と価格推移が見られます</p>

      {items.length === 0 ? (
        <div className="empty">
          条件に合うカードがありません。
          <br />
          「すべて」を押すと絞り込みを解除できます。
        </div>
      ) : (
        <div className="card-grid">
          {items.map((card) => (
            <CardTile key={card.id} card={card} />
          ))}
        </div>
      )}

      {lastPage > 1 ? (
        <div className="pager">
          {page > 1 ? <Link href={pageHref(page - 1)}>前へ</Link> : null}
          <span>
            {page} / {lastPage}
          </span>
          {page < lastPage ? <Link href={pageHref(page + 1)}>次へ</Link> : null}
        </div>
      ) : null}
    </>
  );
}
