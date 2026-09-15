import type { CardSummary } from "@/lib/types";

type ThumbCard = Pick<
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
      {/* パラレルは実物のカードのように光沢が左右に流れる。効果だけなので
          読み上げやレイアウトには影響しない（pointer-events も切ってある）。 */}
      {src && card.is_parallel ? <span className="holo-sweep" aria-hidden="true" /> : null}
      {showChips && card.rarity ? (
        <span className={`rarity-chip ${card.rarity === "UR" ? "ur" : ""}`}>{card.rarity}</span>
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
      {src && card.is_parallel ? <span className="holo-sweep" aria-hidden="true" /> : null}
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
