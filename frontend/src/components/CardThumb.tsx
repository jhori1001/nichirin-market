import { PUBLIC_BASE } from "@/lib/api";
import type { CardSummary } from "@/lib/types";

type ThumbCard = Pick<
  CardSummary,
  | "konami_image_key"
  | "image_front_url"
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
 * カード画像。
 *
 * APIのサムネイル生成エンドポイントを使う（元画像は1枚300〜450KBあり、
 * 一覧で60枚並べると重いため）。幅400pxで1枚30KB程度になる。
 * 公開時に自前配信をやめる場合は、ここのURLを差し替えるだけで全画面に反映される。
 */
export function thumbUrl(card: ThumbCard, width = 400): string | null {
  if (card.konami_image_key) {
    return `${PUBLIC_BASE}/api/images/${card.konami_image_key}?side=front&w=${width}`;
  }
  return card.image_front_url;
}

/** 一覧のタイル。画像を主役にして、レアリティだけ角に出す。 */
export function CardArt({
  card,
  width,
  showChips = true,
}: {
  card: ThumbCard;
  width?: number;
  showChips?: boolean;
}) {
  const src = thumbUrl(card, width ?? (isLandscape(card) ? 600 : 400));
  const alt = card.name ?? card.card_id ?? "カード画像";
  return (
    <div className={`card-art ${isLandscape(card) ? "landscape" : ""}`}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={alt} loading="lazy" decoding="async" />
      ) : (
        <div className="card-art-empty">画像なし</div>
      )}
      {showChips && card.rarity ? (
        <span className={`rarity-chip ${card.rarity === "UR" ? "ur" : ""}`}>{card.rarity}</span>
      ) : null}
      {showChips && card.is_parallel ? <span className="parallel-chip">パラレル</span> : null}
    </div>
  );
}

/** 詳細ページの大きい画像。 */
export function CardArtLarge({ card }: { card: ThumbCard }) {
  const src = thumbUrl(card, 600);
  const alt = card.name ?? card.card_id ?? "カード画像";
  return (
    <div className={`detail-art ${isLandscape(card) ? "landscape" : ""}`}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={alt} decoding="async" />
      ) : (
        <div className="card-art-empty">画像なし</div>
      )}
    </div>
  );
}

/** ランキング行の小さいサムネ。 */
export function CardArtMini({ card }: { card: ThumbCard }) {
  const src = thumbUrl(card, 200);
  return (
    <div className={`rank-art ${isLandscape(card) ? "landscape" : ""}`}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={card.name ?? ""} loading="lazy" decoding="async" />
      ) : null}
    </div>
  );
}
