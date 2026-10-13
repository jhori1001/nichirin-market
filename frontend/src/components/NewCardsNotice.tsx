import Link from "next/link";
import type { CardSummary } from "@/lib/types";
import { cardHref } from "@/components/BigTile";
import { dayLabel, stripDisplaySuffix } from "@/lib/format";

/** レアリティの読み。PRは「プロモ」の方が伝わるので、ここだけ言い換える。 */
const RARITY_WORD: Record<string, string> = { PR: "プロモ" };

/** 「10/11 冨岡義勇 プロモを追加しました」のような1件ぶんの文。 */
function noticeText(card: CardSummary): string {
  const name = stripDisplaySuffix(card.name) || "（名称未入力）";
  const rarity = card.rarity ? (RARITY_WORD[card.rarity] ?? card.rarity) : null;
  const tag = [card.series, rarity].filter(Boolean).join(" ");
  return `${dayLabel(card.first_seen_at)} ${name}${tag ? ` ${tag}` : ""}を追加しました`;
}

/** ホームの「お知らせ」。新しく追加されたカードだけを文で知らせる。 */
export function NewCardsNotice({ cards }: { cards: CardSummary[] }) {
  if (cards.length === 0) return null;

  return (
    <section className="rank-section new-cards-notice">
      <div className="section-head accent-price">
        <h2 className="section-head-title">お知らせ</h2>
      </div>
      <div className="new-cards-row">
        {cards.map((card) => (
          <Link key={card.id} href={cardHref(card)} className="new-cards-item">
            {noticeText(card)}
          </Link>
        ))}
      </div>
    </section>
  );
}
