import type { CardSummary } from "@/lib/types";

/**
 * 実際にタイル・一覧・並び替えに出す金額。
 *
 * サポートカードはショップ参考価格を優先する。Yahoo!フリマにはほぼ
 * 出品・在庫が無く、フリマの古い実績より店の値段のほうが実態に近い
 * （2026-10-05、ユーザー指示）。バトルカードは今まで通りフリマ優先、
 * 無ければショップ参考価格。
 *
 * 画面（BigTile）・一覧の並び替え（queries.ts）の両方から同じ関数を使い、
 * 「並び順」と「実際に出る金額」が食い違わないようにする。
 */
export function effectivePrice(card: CardSummary): number | null {
  if (card.card_type === "support") {
    return card.shop_price?.price ?? card.display_price ?? null;
  }
  return card.display_price ?? card.shop_price?.price ?? null;
}
