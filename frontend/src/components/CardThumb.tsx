import type { CSSProperties } from "react";
import { cardAccent } from "@/lib/format";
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

/** 枠の色を CSS 変数として渡す。パラレルは金、それ以外はレアリティ色。 */
function rarityStyle(card: Pick<CardSummary, "rarity" | "is_parallel">): CSSProperties {
  return { "--rarity": cardAccent(card) } as CSSProperties;
}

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
 * 公式の画像URLをそのまま参照する。以前は FastAPI が縮小して自前配信していたが、
 * 一般公開するにあたり自前配信をやめた（README 9章の方針）。
 *
 * 引数の width は受け取るだけで使っていない。公式URLはサイズを指定できないため。
 * 元画像は1枚300〜450KBあるので、一覧では loading="lazy" で読み込みを遅らせている。
 */
export function thumbUrl(card: ThumbCard, _width = 400): string | null {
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
    <div className={`card-art ${isLandscape(card) ? "landscape" : ""}`} style={rarityStyle(card)}>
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
    <div className={`detail-art ${isLandscape(card) ? "landscape" : ""}`} style={rarityStyle(card)}>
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
    <div className={`rank-art ${isLandscape(card) ? "landscape" : ""}`} style={rarityStyle(card)}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={card.name ?? ""} loading="lazy" decoding="async" />
      ) : null}
    </div>
  );
}
