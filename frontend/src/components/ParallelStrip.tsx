import Link from "next/link";
import { yen } from "@/lib/format";
import type { CardSummary } from "@/lib/types";
import { effectivePrice } from "@/lib/effectivePrice";
import { cardHref } from "@/components/BigTile";
import { AutoMarquee } from "@/components/AutoMarquee";
import { CardArt } from "@/components/CardThumb";

/**
 * 横に流れるパラレルカードの帯（ホームと、カードのページの上・内訳の上で使う。2026-11-26〜）。
 *
 * compact … カードのページの一番上。カードを小さくして、そのカード自体の名前と相場を押し下げすぎない
 * （2026-11-26、ユーザー指示「小さめにして」）。
 *
 * 2026-10-02: 以前の Marquee は毎フレーム JS で scrollLeft を動かしており重かったので、CSS の transform に作り直した。
 * 2026-11-16: AutoMarquee で、ふだんは流し、指で横に動かせる形にした（アイカツと同じ）。
 * 中身を2つ並べて、1つぶん(-50%)動いたところで元の位置に見えるようにループさせる。
 */
export function ParallelStrip({ cards, compact = false }: { cards: CardSummary[]; compact?: boolean }) {
  if (cards.length === 0) return null;
  return (
    <section className={`rank-section${compact ? " strip-compact" : ""}`}>
      <div className="section-head accent-price">
        <h2 className="section-head-title">
          パラレルカード <small>絵柄ちがいの特別仕様</small>
        </h2>
        <Link href="/cards?is_parallel=true&sort=price_desc" className="section-more">
          すべて見る
        </Link>
      </div>
      <AutoMarquee seconds={32}>
        {[0, 1].map((copy) => (
          <div key={copy} className="auto-marquee-copy" aria-hidden={copy === 1 ? true : undefined}>
            {cards.map((card) => (
              <Link key={card.id} href={cardHref(card)} className="flow-tile">
                <CardArt card={card} showChips={false} />
                <span className="flow-tile-price">{yen(effectivePrice(card))}</span>
              </Link>
            ))}
          </div>
        ))}
      </AutoMarquee>
    </section>
  );
}

/** 帯に流すパラレル: 値段の付いているものを高い順に14枚（ホームと同じ選び方） */
export function pickParallels(cards: CardSummary[]): CardSummary[] {
  const priceOf = (c: CardSummary) => effectivePrice(c) ?? 0;
  return cards
    .filter((c) => c.is_parallel && effectivePrice(c) !== null)
    .sort((a, b) => priceOf(b) - priceOf(a))
    .slice(0, 14);
}
