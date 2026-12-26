"use client";

import Link from "next/link";
import type { CardSummary } from "@/lib/types";
import { cardHref } from "@/components/BigTile";
import { thumbUrl, isLandscape } from "@/lib/cardImage";
import { yen } from "@/lib/format";
import { effectivePrice } from "@/lib/effectivePrice";
import { useUrlParams } from "@/lib/useUrlParams";

/**
 * ランキングの中身（2026-12-26 作り直し。ユーザー指示「候補bでいこ」「値上がり値下がりのDも採用」）。
 *
 * - 高い順: 1〜3位を表彰台（絵を大きく、1位は金の枠）、4位からは1行1枚のリスト
 * - 値上がり・値下がり: 前日比（％）の大きい順のリスト。％の大きさを棒で見せる
 * - すべて・バトル・サポートの絞り込みはどの並びでも使える
 *
 * ページは毎日の更新のあとに1回だけ作る作り置き。並び（?sort=）と種類（?type=）の切り替えはここで行う。
 * 以前はカードごとにグラフを描いていたが、1画面に1〜2枚しか見えず、ページがとても長かったのでやめた（グラフはカードのページで見る）。
 */

export const TABS = [
  { key: "all", label: "すべて" },
  { key: "battle", label: "バトル" },
  { key: "support", label: "サポート" },
] as const;

const SORTS = [
  { key: "price", label: "高い順", lead: "販売中の平均の高い順" },
  { key: "up", label: "値上がり", lead: "前日からの値上がりが大きい順" },
  { key: "down", label: "値下がり", lead: "前日からの値下がりが大きい順" },
] as const;

type TabKey = (typeof TABS)[number]["key"];
type SortKey = (typeof SORTS)[number]["key"];

/** 高い順に出す枚数 */
const MAX = 40;
/** 値上がり・値下がりに出す枚数 */
const MAX_MOVERS = 20;

const pick = <T extends { key: string }>(list: readonly T[], v: string | null | undefined, d: T["key"]) =>
  (list.find((t) => t.key === v)?.key ?? d) as T["key"];

const href = (sort: SortKey, type: TabKey) => {
  const q = new URLSearchParams();
  if (sort !== "price") q.set("sort", sort);
  if (type !== "all") q.set("type", type);
  const s = q.toString();
  return s ? `/ranking?${s}` : "/ranking";
};

/** 画面に出す金額と、前日比を出してよいか（/api/x-ranking.json と同じ決め方。並び順の effectivePrice と食い違わない） */
function priceOf(card: CardSummary) {
  const useShop =
    card.shop_price !== null &&
    (card.card_type === "support" || card.display_date !== null || card.display_price === null);
  return {
    useShop,
    price: useShop ? (card.shop_price?.price ?? null) : effectivePrice(card),
    diff: useShop ? null : card.diff_amount,
    ratio: useShop ? null : card.diff_ratio,
  };
}

function Chips({ card, shop }: { card: CardSummary; shop: boolean }) {
  return (
    <span className="rk2-chips">
      {card.rarity ? (
        <span className={`rk2-chip ${card.rarity === "UR" ? "is-ur" : ""} ${card.rarity === "MR" ? "is-mr" : ""}`}>{card.rarity}</span>
      ) : null}
      {card.is_parallel ? <span className="rk2-chip is-p">パラレル</span> : null}
      {card.series ? <span className="rk2-chip">{card.series}</span> : null}
      {shop ? <span className="rk2-chip is-shop">ショップ</span> : null}
    </span>
  );
}

function Diff({ amount }: { amount: number | null }) {
  if (amount === null) return <small className="rk2-zz">前日比 —</small>;
  const cls = amount > 0 ? "rk2-up" : amount < 0 ? "rk2-dn" : "rk2-zz";
  return <small className={cls}>{amount > 0 ? "+" : ""}{yen(amount)}</small>;
}

function Art({ card, className }: { card: CardSummary; className: string }) {
  const src = thumbUrl(card);
  return (
    <span className={`${className} ${isLandscape(card) ? "is-wide" : ""}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {src ? <img src={src} alt={card.name ?? ""} loading="lazy" decoding="async" /> : null}
    </span>
  );
}

function Row({ card, no, mover, max }: { card: CardSummary; no: number; mover?: "up" | "down"; max?: number }) {
  const p = priceOf(card);
  const medal = no <= 3 ? ` is-${no}` : "";
  return (
    <li>
      <Link href={cardHref(card)} className="rk2-row">
        <span className={`rk2-no${medal}`}>{no}</span>
        <Art card={card} className="rk2-art" />
        <span className="rk2-body">
          <strong>{card.name ?? "（名称未入力）"}</strong>
          <Chips card={card} shop={p.useShop} />
          {mover && p.ratio !== null && max ? (
            <span className={`rk2-bar ${mover === "down" ? "is-dn" : ""}`}>
              <i style={{ width: `${Math.max(6, (Math.abs(p.ratio) / max) * 100)}%` }} />
            </span>
          ) : (
            <span className="rk2-code">{card.card_id ?? ""}</span>
          )}
        </span>
        <span className="rk2-price">
          {mover && p.ratio !== null ? (
            <>
              <b className={mover === "up" ? "rk2-up" : "rk2-dn"}>
                {p.ratio > 0 ? "+" : ""}
                {p.ratio.toFixed(1)}%
              </b>
              <small className="rk2-zz">
                {yen(p.price)}
                {card.asking_count !== null ? `・出品${card.asking_count}件` : ""}
              </small>
            </>
          ) : (
            <>
              <b>{yen(p.price)}</b>
              <Diff amount={p.diff} />
            </>
          )}
        </span>
      </Link>
    </li>
  );
}

function Podium({ top }: { top: CardSummary[] }) {
  // 2位・1位・3位の順に並べ、1位をまん中で大きく
  const order = [top[1], top[0], top[2]].map((c, i) => ({ c, no: [2, 1, 3][i] })).filter((x) => x.c);
  return (
    <ol className="rk2-podium">
      {order.map(({ c, no }) => {
        const p = priceOf(c);
        return (
          <li key={c.id} className={`rk2-pod is-${no}`}>
            <Link href={cardHref(c)}>
              <span className="rk2-pod-no">{no}</span>
              <Art card={c} className="rk2-pod-art" />
              <span className="rk2-pod-name">{c.name ?? "（名称未入力）"}</span>
              <b>{yen(p.price)}</b>
              <Diff amount={p.diff} />
            </Link>
          </li>
        );
      })}
    </ol>
  );
}

export function RankingFromUrl(props: RankingProps) {
  const params = useUrlParams();
  return <RankingView {...props} type={params.get("type")} sort={params.get("sort")} />;
}

type RankingProps = {
  /** 相場の付いたカード全部（高い順） */
  cards: CardSummary[];
};

export function RankingView({ cards, type, sort }: RankingProps & { type?: string | null; sort?: string | null }) {
  const tab = pick(TABS, type, "all") as TabKey;
  const order = pick(SORTS, sort, "price") as SortKey;
  const inTab = cards.filter((c) => tab === "all" || c.card_type === tab);
  const lead = SORTS.find((s) => s.key === order)!.lead;

  let body: React.ReactNode;
  if (order === "price") {
    const shown = inTab.slice(0, MAX);
    body = shown.length ? (
      <>
        <Podium top={shown.slice(0, 3)} />
        <ol className="rk2-list" start={4}>
          {shown.slice(3).map((c, i) => (
            <Row key={c.id} card={c} no={i + 4} />
          ))}
        </ol>
      </>
    ) : null;
  } else {
    const movers = inTab
      .filter((c) => {
        const r = priceOf(c).ratio;
        return r !== null && (order === "up" ? r > 0 : r < 0);
      })
      .sort((a, b) => {
        const ra = priceOf(a).ratio ?? 0;
        const rb = priceOf(b).ratio ?? 0;
        return order === "up" ? rb - ra : ra - rb;
      })
      .slice(0, MAX_MOVERS);
    const max = Math.max(...movers.map((c) => Math.abs(priceOf(c).ratio ?? 0)), 1);
    body = movers.length ? (
      <>
        <ol className="rk2-list">
          {movers.map((c, i) => (
            <Row key={c.id} card={c} no={i + 1} mover={order} max={max} />
          ))}
        </ol>
        <p className="rk2-note">
          前日比は、販売中の出品の平均（状態すべて）をくらべたものです。出品が少ないカードは1件の出品で大きく動くので、出品の件数もあわせて見てください。
        </p>
      </>
    ) : null;
  }

  return (
    <>
      <p className="rk2-lead">{lead}</p>
      <nav className="rk2-sorts" aria-label="並び">
        {SORTS.map((s) => (
          <Link key={s.key} href={href(s.key, tab)} className={s.key === order ? "is-on" : undefined} aria-current={s.key === order ? "page" : undefined}>
            {s.label}
          </Link>
        ))}
      </nav>
      <nav className="rank-tabs" aria-label="種類">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={href(order, t.key)}
            className={`rank-tab ${t.key === tab ? "current" : ""}`}
            aria-current={t.key === tab ? "page" : undefined}
          >
            {t.label}
          </Link>
        ))}
      </nav>
      {body ?? <div className="empty">{order === "price" ? "価格データがまだありません。" : "今日はこの並びに入るカードがありません。"}</div>}
    </>
  );
}
