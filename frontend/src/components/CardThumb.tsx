"use client";

import { useRef } from "react";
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

/**
 * パラレルの光沢を、マウスの左右移動や指でのドラッグに合わせて動かす。
 *
 * 自動では動かない（何もしていないときは中央で止まったまま）。実物の
 * カードを傾けて光の反射を確かめるときの動きに近づけている。
 * 高頻度で呼ばれるので、React の再描画は起こさず直接 style を書き換える。
 */
function useHoloPointer(active: boolean) {
  const ref = useRef<HTMLDivElement>(null);

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!active) return;
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0) return;
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    // 帯の幅ぶん余裕を持たせ、端まで動かしたときも帯が画面外に抜けきるようにする
    el.style.setProperty("--holo-x", `${(ratio * 160 - 30).toFixed(1)}%`);
  }

  function reset() {
    if (!active) return;
    // 触れていないときは中央に戻す。マウスは外れたとき（pointerleave）、
    // 指はタップを離したとき（pointerup。指はホバーが無く leave が来ないため）
    ref.current?.style.removeProperty("--holo-x");
  }

  return { ref, onPointerMove, onPointerLeave: reset, onPointerUp: reset };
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
  const holo = useHoloPointer(card.is_parallel && !!src);
  return (
    <div
      ref={holo.ref}
      className={`card-art ${isLandscape(card) ? "landscape" : ""}`}
      onPointerMove={holo.onPointerMove}
      onPointerLeave={holo.onPointerLeave}
      onPointerUp={holo.onPointerUp}
    >
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={alt} loading="lazy" decoding="async" />
      ) : (
        <div className="card-art-empty">画像なし</div>
      )}
      {src ? <Watermark /> : null}
      {/* パラレルは実物のカードのような光沢。マウスや指の位置に合わせて動く
          （自動では動かない）。効果だけなので読み上げにもクリックにも
          渡らない（pointer-events も切ってある）。 */}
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
  const holo = useHoloPointer(card.is_parallel && !!src);
  return (
    <div
      ref={holo.ref}
      className={`detail-art ${isLandscape(card) ? "landscape" : ""}`}
      onPointerMove={holo.onPointerMove}
      onPointerLeave={holo.onPointerLeave}
      onPointerUp={holo.onPointerUp}
    >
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
