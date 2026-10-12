import Link from "next/link";
import type { CardSummary } from "@/lib/types";
import { cardHref } from "@/components/BigTile";

/** ホームの「お知らせ」。新しく追加されたカードだけを、カード名・弾・レアリティで知らせる。 */
export function NewCardsNotice({ cards }: { cards: CardSummary[] }) {
  if (cards.length === 0) return null;

  return (
    <section className="notice new-cards-notice">
      <h3>お知らせ</h3>
      <ul className="new-cards-list">
        {cards.map((card) => (
          <li key={card.id}>
            <Link href={cardHref(card)}>
              <span className="new-cards-name">{card.name ?? "（名称未入力）"}</span>
              <span className="new-cards-meta">
                {[card.series, card.rarity].filter(Boolean).join(" ・ ")}
              </span>
            </Link>
            <span className="new-cards-tag">追加</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
