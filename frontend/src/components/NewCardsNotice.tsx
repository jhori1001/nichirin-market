import Link from "next/link";
import type { CardSummary } from "@/lib/types";
import { cardHref } from "@/components/BigTile";
import { dayLabel, stripDisplaySuffix } from "@/lib/format";

/** レアリティの読み。PRは「プロモ」の方が伝わるので、ここだけ言い換える。 */
const RARITY_WORD: Record<string, string> = { PR: "プロモ" };

/**
 * 同じ日に同じ弾のカードがこの枚数以上まとめて入ったら、1枚ずつではなく
 * 「12/3 3弾（60枚）を追加しました」の1行にまとめる（2026-12-03、ユーザー指示
 * 「お知らせにまとめて3弾を追加しましたって感じにして」）。プロモのように
 * 1〜2枚ずつ増えるものは、今までどおり1枚ずつ知らせる。
 */
const SERIES_GROUP_MIN = 5;

/** お知らせに並べる行の上限 */
const NOTICE_LIMIT = 8;

type Notice = { key: string; href: string; text: string; at: number };

/** 「10/11 冨岡義勇 プロモを追加しました」のような1件ぶんの文。 */
function noticeText(card: CardSummary): string {
  const name = stripDisplaySuffix(card.name) || "（名称未入力）";
  const rarity = card.rarity ? (RARITY_WORD[card.rarity] ?? card.rarity) : null;
  const tag = [card.series, rarity].filter(Boolean).join(" ");
  return `${dayLabel(card.first_seen_at)} ${name}${tag ? ` ${tag}` : ""}を追加しました`;
}

function buildNotices(cards: CardSummary[]): Notice[] {
  const groups = new Map<string, CardSummary[]>();
  for (const card of cards) {
    if (!card.series) continue;
    const key = `${card.series}|${dayLabel(card.first_seen_at)}`;
    groups.set(key, [...(groups.get(key) ?? []), card]);
  }

  const grouped = new Set<number>();
  const notices: Notice[] = [];
  for (const [key, list] of groups) {
    if (list.length < SERIES_GROUP_MIN) continue;
    const series = list[0].series as string;
    list.forEach((c) => grouped.add(c.id));
    notices.push({
      key: `series-${key}`,
      href: `/cards?series=${encodeURIComponent(series)}`,
      text: `${dayLabel(list[0].first_seen_at)} ${series}（${list.length}枚）を追加しました`,
      at: Math.max(...list.map((c) => new Date(c.first_seen_at).getTime())),
    });
  }
  for (const card of cards) {
    if (grouped.has(card.id)) continue;
    notices.push({
      key: `card-${card.id}`,
      href: cardHref(card),
      text: noticeText(card),
      at: new Date(card.first_seen_at).getTime(),
    });
  }
  return notices.sort((a, b) => b.at - a.at).slice(0, NOTICE_LIMIT);
}

/** ホームの「お知らせ」。新しく追加されたカード（弾ごと、またはプロモ1枚ずつ）を文で知らせる。 */
export function NewCardsNotice({ cards }: { cards: CardSummary[] }) {
  const notices = buildNotices(cards);
  if (notices.length === 0) return null;

  return (
    <section className="rank-section new-cards-notice">
      <div className="section-head accent-price">
        <h2 className="section-head-title">お知らせ</h2>
      </div>
      <div className="new-cards-row">
        {notices.map((n) => (
          <Link key={n.key} href={n.href} className="new-cards-item">
            {n.text}
          </Link>
        ))}
      </div>
    </section>
  );
}
