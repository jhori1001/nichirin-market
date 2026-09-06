import Link from "next/link";
import { Suspense } from "react";
import { fetchCards } from "@/lib/api";
import { num, pickCondition, yen } from "@/lib/format";
import type { CardSummary } from "@/lib/types";
import { CardArt } from "@/components/CardThumb";
import { CardFilters } from "@/components/CardFilters";
import { ErrorBox } from "@/components/ErrorBox";

export const dynamic = "force-dynamic";

const PER_PAGE = 60;

type SearchParams = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

function cardHref(card: CardSummary) {
  return `/cards/${encodeURIComponent(card.card_id ?? card.konami_image_key)}`;
}

/** 一覧ではカードそのものを主役にする。細かい数字は詳細ページで見せる。 */
function CardTile({ card }: { card: CardSummary }) {
  // 状態が混ざると相場がぶれるので、一覧では「完美品」の価格を出す。
  // 完美品の出品が無いカードだけ「すべて」にフォールバックする。
  const mint = pickCondition(card.conditions, "mint");
  const all = pickCondition(card.conditions, "all");
  const shown =
    mint && (mint.average_price !== null || mint.lowest_asking_price !== null) ? mint : all;

  const price = shown?.average_price ?? shown?.lowest_asking_price ?? null;
  const isAsking = shown?.average_price === null || shown?.average_price === undefined;
  const gradeLabel = shown?.grade === "mint" ? "完美品" : shown?.grade === "damaged" ? "傷あり" : "";

  // 7日間の変動。上げ下げが一目で分かると、一覧を眺める意味が出る
  const change = shown?.change_7d_ratio ?? null;

  return (
    <Link href={cardHref(card)} className="card-tile">
      <CardArt card={card} />
      <div className="card-meta">
        <div className="card-name">{card.name ?? "（名称未入力）"}</div>
        {price !== null ? (
          <>
            <div className="card-price-label">
              {isAsking ? "販売中の最安" : gradeLabel ? `${gradeLabel}の取引価格` : "取引価格"}
            </div>
            <div className="card-price-row">
              <span className="card-price">{yen(price)}</span>
              {change !== null ? (
                <span className={`card-change ${change >= 0 ? "up" : "down"}`}>
                  {change >= 0 ? "+" : ""}
                  {change.toFixed(1)}%
                </span>
              ) : null}
            </div>
          </>
        ) : (
          <div className="card-price none">データなし</div>
        )}
      </div>
    </Link>
  );
}

export default async function CardsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const sp = await searchParams;
  const page = Math.max(1, Number(first(sp.page)) || 1);

  // URLでは "true" / "false" の文字列で来る。未指定なら絞り込まない
  const parallelParam = first(sp.is_parallel);
  const isParallel = parallelParam ? parallelParam === "true" : null;

  const [listRes, allRes] = await Promise.all([
    fetchCards({
      q: first(sp.q),
      rarity: first(sp.rarity),
      card_type: first(sp.card_type),
      is_parallel: isParallel,
      sort: first(sp.sort) || "card_id",
      page,
      per_page: PER_PAGE,
    }),
    fetchCards({ per_page: 200 }),
  ]);

  if (!listRes.ok) {
    return (
      <>
        <h1 className="page-title">カード</h1>
        <ErrorBox error={listRes.error} />
      </>
    );
  }

  const all = allRes.data?.items ?? [];
  const rarityOptions = ["UR", "SR", "R", "C"].filter((r) => all.some((c) => c.rarity === r));

  const { items, total } = listRes.data;
  const lastPage = Math.max(1, Math.ceil(total / PER_PAGE));

  function pageHref(target: number) {
    const next = new URLSearchParams();
    for (const [key, value] of Object.entries(sp)) {
      const v = first(value);
      if (v) next.set(key, v);
    }
    next.set("page", String(target));
    return `/cards?${next.toString()}`;
  }

  return (
    <>
      <h1 className="page-title">カード</h1>
      <p className="page-sub">{num(total)}枚 · タップすると相場と価格推移が見られます</p>

      <Suspense fallback={<div className="toolbar" />}>
        <CardFilters rarityOptions={rarityOptions} />
      </Suspense>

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
