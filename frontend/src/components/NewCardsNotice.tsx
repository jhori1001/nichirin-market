import Link from "next/link";
import type { CardSummary } from "@/lib/types";
import { cardHref } from "@/components/BigTile";

/**
 * ホームの「お知らせ」。新しく追加されたカードだけを、カード名・弾・レアリティで知らせる。
 *
 * 他のランキングと同じ見出し（section-head）にして、中身は右から左へ流れる
 * ループ（.auto-marquee、パラレルカードの横流れと同じ仕組みを再利用）。
 */
export function NewCardsNotice({ cards }: { cards: CardSummary[] }) {
  if (cards.length === 0) return null;

  return (
    <section className="rank-section new-cards-notice">
      <div className="section-head accent-price">
        <h2 className="section-head-title">お知らせ</h2>
      </div>
      <div className="auto-marquee">
        <div className="auto-marquee-track">
          {[0, 1].map((copy) => (
            <div
              key={copy}
              className="auto-marquee-copy"
              aria-hidden={copy === 1 ? true : undefined}
            >
              {cards.map((card) => (
                <Link key={card.id} href={cardHref(card)} className="new-cards-item">
                  <span className="new-cards-name">{card.name ?? "（名称未入力）"}</span>
                  <span className="new-cards-meta">
                    {[card.series, card.rarity].filter(Boolean).join(" ・ ")}
                  </span>
                  <span className="new-cards-tag">追加</span>
                </Link>
              ))}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
