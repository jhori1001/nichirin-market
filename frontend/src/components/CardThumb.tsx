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
const WATERMARK = "KADOSOBA";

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
    <div className={`card-art ${isLandscape(card) ? "landscape" : ""}`}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={alt} loading="lazy" decoding="async" />
      ) : (
        <div className="card-art-empty">画像なし</div>
      )}
      {src ? <Watermark /> : null}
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
  const src = side === "back" ? card.image_back_url : thumbUrl(card, 600);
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
