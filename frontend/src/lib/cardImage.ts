import type { CardSummary } from "@/lib/types";

/**
 * サーバー・クライアントどちらからも呼べる、ただの判定・URL組み立て関数だけを
 * ここに置く。React の hooks やイベントハンドラは持たない（"use client" が
 * 不要な理由）。components/CardThumb.tsx はこれを使う側（"use client"）。
 *
 * 以前は CardThumb.tsx に全部まとめて "use client" を付けていたが、
 * isLandscape() のような判定関数まで「クライアント専用」扱いになり、
 * サーバー側のページ（ホームなど）が直接呼べずに落ちた
 * （"Attempted to call isLandscape() from the server" エラー）。
 */

export type ThumbCard = Pick<
  CardSummary,
  | "konami_image_key"
  | "image_front_url"
  | "image_back_url"
  | "name"
  | "card_id"
  | "rarity"
  | "is_parallel"
  | "card_type"
>;

/**
 * カード画像の向き。
 * バトルカードは縦長 600x870、サポートカードは横長 870x600（実測）。
 * 枠を画像に合わせないと横が切れてしまう。
 */
export function isLandscape(card: Pick<CardSummary, "card_type">): boolean {
  return card.card_type === "support";
}

/**
 * 自前で配っているカード画像のURL。
 *
 * 公式の画像URLは画面から直接読まない。見に来た人のブラウザが毎回
 * 公式のサーバーを叩き、アクセスが増えるほど公式の通信量を使ってしまうため。
 * 画像は毎晩の処理が1回だけ取って card_images に置いている（0016）。
 *
 * 公式に画像が無いカード（URLが空）には null を返し、「画像なし」を出す。
 */
export function cardImageUrl(
  card: ThumbCard,
  side: "front" | "back",
  variant: "thumb" | "large",
): string | null {
  const official = side === "back" ? card.image_back_url : card.image_front_url;
  if (!official) return null;
  return `/img/cards/${card.konami_image_key}/${side}-${variant}.webp`;
}

/** 一覧やタイル用の縮小版（1枚20〜30KB）。 */
export function thumbUrl(card: ThumbCard): string | null {
  return cardImageUrl(card, "front", "thumb");
}
