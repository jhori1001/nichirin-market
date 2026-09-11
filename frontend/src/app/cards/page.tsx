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
import { OwnStepper } from "@/components/OwnStepper";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `カード一覧｜${SITE.game}の相場・価格推移｜${SITE.name}`,
  description:
    `${SITE.game}（${SITE.gameShort}）の収録カードを一覧で。レアリティやパラレルで絞り込み、`
    + "実際に売れた価格の平均をカードごとに確認できます。",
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
    mint && (mint.average_price !== null || mint.lowest_asking_price !== null) ? mint : all;

  // 出す値段は「実際に売れた値段の平均」だけにする。
  // 売れた記録が足りないカードで販売中の希望価格を代わりに出すと、
  // 1人が付けた強気な値段が相場に見えてしまう（R・Cで実際に起きていた。
  // 成約300円のカードが1,222円と表示されていた）。
  const price = shown?.average_price ?? null;
  const asking = shown?.lowest_asking_price ?? null;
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
        ) : (
          <>
            <div className="card-price none">取引データなし</div>
            {asking !== null ? (
              <div className="card-asking">販売中 {yen(asking)}</div>
            ) : null}
          </>
        )}
        {/* 一覧から次々に登録できるようにする。押してもカードのページへは飛ばない */}
        <OwnStepper cardKey={card.card_id ?? card.konami_image_key} variant="tile" />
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
      // 値段が付いていないカードは出さない。
      // Yahoo!フリマに単品出品が無いものは「データなし」が並ぶだけになるため。
      has_price: true,
      sort: first(sp.sort) || "card_id",
      page,
      per_page: PER_PAGE,
    }),
    fetchCards({ has_price: true, per_page: 200 }),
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
