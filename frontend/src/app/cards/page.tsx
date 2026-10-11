import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { fetchCards } from "@/lib/api";
import { CONDITION_LABEL, num, pickCondition, yen } from "@/lib/format";
import { SITE } from "@/lib/site";
import type { CardSummary } from "@/lib/types";
import { CardArt } from "@/components/CardThumb";
import { CardFilters } from "@/components/CardFilters";
import { ErrorBox } from "@/components/ErrorBox";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `カード一覧｜${SITE.game}の相場・価格推移｜${SITE.name}`,
  description:
    `${SITE.game}（${SITE.gameShort}）の収録カードを一覧で。レアリティやパラレルで絞り込み、`
    + "販売中の出品の平均をカードごとに確認できます。",
  // 絞り込みや並び替えを付けたURLも同じ一覧なので、本物はここだと伝える
  alternates: { canonical: "/cards" },
};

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
  // 状態が混ざると相場がぶれるので、一覧では「美品」の価格を出す。
  // 美品の出品が無いカードだけ「すべて」にフォールバックする。
  const mint = pickCondition(card.conditions, "mint");
  const all = pickCondition(card.conditions, "all");
  const shown =
    mint && mint.display_price !== null ? mint : all;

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
      series: first(sp.series),
      card_type: first(sp.card_type),
      is_parallel: isParallel,
      // 値段が付いていないカードも出す。ここは相場表ではなくカードの目録で、
      // 「このセットに何が入っているか」を見に来る人がいる。
      // 出品が無いカードを隠すと、収録カードの一覧として穴が空いてしまう
      // （相場の順位は /ranking のほうで、値の付いたものだけを並べている）。
      sort: first(sp.sort) || "card_id",
      page,
      per_page: PER_PAGE,
    }),
    // 絞り込みの選択肢も全カードから作る。そうしないと、出品がまだ無い弾が
    // 「弾」の選択肢に出てこない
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
  const rarityOptions = ["UR", "SR", "R", "C", "PR"].filter((r) => all.some((c) => c.rarity === r));
  // 弾は決め打ちにしない。2弾が追加されれば自動で選択肢に出る
  const seriesOptions = [...new Set(all.map((c) => c.series).filter(Boolean))].sort() as string[];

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
        <CardFilters rarityOptions={rarityOptions} seriesOptions={seriesOptions} />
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
