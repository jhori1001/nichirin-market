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

/** cards.name の末尾に付けた表示用の飾り（「竈門禰豆子（プロモ）」の「（プロモ）」）を除く。
 *  backend/app/services/normalize.py の strip_display_suffix と同じ正規表現。 */
export function stripDisplaySuffix(name: string | null | undefined): string {
  if (!name) return "";
  return name.replace(/[（(][^）()]*[）)]\s*$/, "").trim();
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
  promo: "ロケテスト・プロモ",
  goods: "カード以外の商品",
  other_card: "別カード混在",
  other_series: "別の弾",
  other_names: "複数キャラまとめ",
  ambiguous_series: "弾が決められない",
  parallel_mismatch: "パラレル区分ちがい",
  rarity_mismatch: "レアリティちがい",
  low_score: "スコア不足",
  parallel_suspect: "パラレルの疑い",
  normal_suspect: "通常版の疑い",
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
  mint: "美品",
  damaged: "傷あり",
  unknown: "状態不明",
};



// ---------------------------------------------------------------- 外部の検索

/**
 * そのカードをフリマで探すときの検索語。
 *
 * カード名とレアリティだけ。パラレルは絵柄も値段も別物なので、
 * それだけは足して通常版と混ざらないようにする。
 */
export function searchKeyword(card: {
  name: string | null;
  rarity: string | null;
  is_parallel: boolean;
}): string {
  const parts = [card.name ?? "", card.rarity ?? ""];
  if (card.is_parallel) parts.push("パラレル");
  return parts.filter(Boolean).join(" ");
}

/** Yahoo!フリマの検索結果。 */
export function yahooSearchUrl(keyword: string): string {
  return `https://paypayfleamarket.yahoo.co.jp/search/${encodeURIComponent(keyword)}`;
}

/**
 * メルカリの検索結果。アフィリエイトIDが設定されていれば付ける。
 *
 * メルカリアンバサダーのリンクは afid= を足すだけなので、
 * カードごとに手で作らなくても組み立てられる。
 */
export function mercariSearchUrl(keyword: string, affiliateId: string): string {
  const url = new URL("https://jp.mercari.com/search");
  url.searchParams.set("keyword", keyword);
  if (affiliateId) url.searchParams.set("afid", affiliateId);
  return url.toString();
}


/** 相場の見出しに付けるラベル。何の数字かを取り違えないように */
export function basisLabel(basis: "asking" | "sold" | null | undefined): string {
  return basis === "sold" ? "取引の平均" : "販売中の平均";
}
