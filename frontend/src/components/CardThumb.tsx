import { cardImageUrl, isLandscape, thumbUrl, type ThumbCard } from "@/lib/cardImage";

/**
 * カードの絵を出すだけの部品。
 *
 * hooks もイベントも持たないので "use client" は付けない。
 * 判定・URL組み立ての関数は lib/cardImage.ts 側にある
 * （以前ここに置いたまま "use client" を付けて、サーバーから呼べず落ちた）。
 */

/**
 * 画像の上に重ねる透かし。
 *
 * 空文字にすると、どの画像からも一度に消える。画像は KONAMI 公式のものを
 * そのまま参照しているので、権利の話がついていない間に外す必要が出たら
 * ここだけ空にする。
 */
const WATERMARK = "";

/** 斜めに重ねる文字。画像そのものは変えず、上に載せているだけ。 */
export function Watermark() {
  if (!WATERMARK) return null;
  // 読み上げにも検索にも渡らないようにする（カード名ではないため）
  return (
    <span className="card-watermark" aria-hidden="true">
      {WATERMARK}
    </span>
  );
}

/** 一覧のタイル。画像を主役にして、レアリティだけ角に出す。 */
export function CardArt({
  card,
  showChips = true,
}: {
  card: ThumbCard;
  width?: number;
  showChips?: boolean;
}) {
  const src = thumbUrl(card);
  const alt = card.name ?? card.card_id ?? "カード画像";
  return (
    <div className={`card-art ${isLandscape(card) ? "landscape" : ""}`}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={alt} loading="lazy" decoding="async" />
      ) : (
        <div className="card-art-empty">画像なし</div>
      )}
      {src ? <Watermark /> : null}
      {showChips && card.rarity ? (
        <span
          className={`rarity-chip ${card.rarity === "UR" ? "ur" : ""} ${card.rarity === "PR" ? "pr" : ""}`}
        >
          {card.rarity}
        </span>
      ) : null}
      {showChips && card.is_parallel ? <span className="parallel-chip">パラレル</span> : null}
    </div>
  );
}

/**
 * 詳細ページの大きい画像。
 *
 * 効果の文は裏面に刷られているので、裏も出せるようにしている。
 * 表と裏で縦横の比は変わらない。
 */
export function CardArtLarge({
  card,
  side = "front",
}: {
  card: ThumbCard;
  side?: "front" | "back";
}) {
  const src = cardImageUrl(card, side, "large");
  const alt =
    (card.name ?? card.card_id ?? "カード") + (side === "back" ? "の裏面（効果）" : "の画像");
  return (
    <div className={`detail-art ${isLandscape(card) ? "landscape" : ""}`}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={alt} decoding="async" />
      ) : (
        <div className="card-art-empty">画像なし</div>
      )}
      {src ? <Watermark /> : null}
    </div>
  );
}

/** ランキング行の小さいサムネ。 */
export function CardArtMini({ card }: { card: ThumbCard }) {
  const src = thumbUrl(card);
  return (
    <div className={`rank-art ${isLandscape(card) ? "landscape" : ""}`}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={card.name ?? ""} loading="lazy" decoding="async" />
      ) : null}
    </div>
  );
}
