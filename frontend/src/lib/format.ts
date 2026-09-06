export function yen(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  return `${value.toLocaleString("ja-JP")}円`;
}

export function num(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  return value.toLocaleString("ja-JP");
}

export function dateLabel(value: string | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString("ja-JP", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function dayLabel(value: string | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString("ja-JP", { month: "2-digit", day: "2-digit" });
}

export function cardLabel(name: string | null, cardId: string | null, key: string): string {
  if (name && cardId) return `${cardId} ${name}`;
  if (name) return name;
  if (cardId) return cardId;
  return `未整備 (${key.slice(0, 8)})`;
}

/** sale_listings.exclusion_reason を日本語にする。 */
export const EXCLUSION_LABEL: Record<string, string> = {
  adopted: "採用",
  set: "セット販売",
  bulk: "まとめ売り",
  complete: "コンプリート",
  deck: "デッキ・おまけ",
  other_card: "別カード混在",
  parallel_mismatch: "パラレル区分ちがい",
  rarity_mismatch: "レアリティちがい",
  low_score: "スコア不足",
};

export function exclusionLabel(reason: string | null): string {
  if (!reason) return "採用";
  return EXCLUSION_LABEL[reason] ?? reason;
}

export const CARD_TYPE_LABEL: Record<string, string> = {
  battle: "バトル",
  support: "サポート",
};


/** 状態別の相場から目的のものを取り出す。無ければ null。 */
export function pickCondition<T extends { grade: string }>(
  list: T[] | undefined,
  grade: string,
): T | null {
  return list?.find((c) => c.grade === grade) ?? null;
}

export const CONDITION_LABEL: Record<string, string> = {
  all: "すべて",
  mint: "完美品",
  damaged: "傷あり",
  unknown: "状態不明",
};

/**
 * カード画像の枠の色。
 *
 * 一覧をざっと見たときに、文字を読まなくてもレア度が分かるようにするためのもの。
 *
 * パラレルは最上位として扱い、レアリティに関係なく金にする
 * （通常版とパラレルは値段の桁が変わるので、そこが一番に分かってほしい）。
 */
const PARALLEL_GOLD = "#c9971f";
const FALLBACK = "#d63b4a";

const RARITY_ACCENT: Record<string, string> = {
  UR: "#d63b4a",
  SR: "#7d5bbe",
  R: "#3f7fb5",
  C: "#5f6b7a",
};

export function cardAccent(card: {
  rarity?: string | null;
  is_parallel?: boolean | null;
}): string {
  if (card.is_parallel) return PARALLEL_GOLD;
  if (!card.rarity) return FALLBACK;
  return RARITY_ACCENT[card.rarity.toUpperCase()] ?? FALLBACK;
}
