"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { CardSummary } from "@/lib/types";
import { CardArtLarge, Watermark } from "@/components/CardThumb";

type FlipCard = Pick<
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
 * 表と裏を切り替えられるカード画像。押すと画面いっぱいに開く。
 *
 * 効果や能力の文はカードの裏面に刷られていて、KONAMI公式は表と裏の
 * どちらも公開している。ただし一覧の中の大きさでは細かい字が読めないので、
 * 押したら大きく開き、もう一度押すとさらに拡大して端末の幅からはみ出させる
 * （はみ出したぶんは指で動かして読む）。
 */
export function CardArtFlip({ card }: { card: FlipCard }) {
  const [side, setSide] = useState<"front" | "back">("front");
  const [open, setOpen] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  // 画面いっぱいの表示は body の直下に置くので、組み立て後にだけ描く
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  const hasBack = Boolean(card.image_back_url);
  const shown = hasBack ? side : "front";
  const src = shown === "back" ? card.image_back_url : card.image_front_url;
  const label =
    (card.name ?? card.card_id ?? "カード") + (shown === "back" ? "の裏面（効果）" : "の画像");

  useEffect(() => {
    if (!open) return;

    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    window.addEventListener("keydown", onKey);

    // 開いている間は後ろのページを動かさない。閉じたら元の設定に戻す
    const before = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = before;
    };
  }, [open]);

  // 閉じたら拡大も戻す。次に開いたとき、いきなり拡大済みだと驚く
  useEffect(() => {
    if (!open) setZoomed(false);
  }, [open]);

  const sideButtons = (className: string) =>
    hasBack ? (
      <div className={className}>
        <button
          type="button"
          className={side === "front" ? "current" : ""}
          onClick={() => setSide("front")}
          aria-pressed={side === "front"}
        >
          表面
        </button>
        <button
          type="button"
          className={side === "back" ? "current" : ""}
          onClick={() => setSide("back")}
          aria-pressed={side === "back"}
        >
          裏面（効果）
        </button>
      </div>
    ) : null;

  const overlay = (
    <div
      className="lightbox"
      role="dialog"
      aria-modal="true"
      aria-label={label}
      // 画像の外側を押したら閉じる
      onClick={() => setOpen(false)}
    >
      <div className="lightbox-head">
        <button
          type="button"
          className="lightbox-close"
          onClick={() => setOpen(false)}
          aria-label="閉じる"
        >
          ×
        </button>
      </div>

      {/* カードの外（この枠の余白）を押したら閉じる。
          止めるのは絵の上だけにする。ここで丸ごと止めていたせいで、
          絵の脇を押しても閉じなかった。 */}
      <div className={`lightbox-body ${zoomed ? "zoomed" : ""}`}>
        <div
          className="lightbox-art"
          onClick={(e) => {
            e.stopPropagation();
            setZoomed((z) => !z);
          }}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") setZoomed((z) => !z);
          }}
        >
          {src ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={src} alt={label} decoding="async" />
          ) : null}
          {src ? <Watermark /> : null}
        </div>
      </div>

      <div className="lightbox-foot" onClick={(e) => e.stopPropagation()}>
        {sideButtons("lightbox-sides")}
        <p className="lightbox-hint">
          {zoomed ? "カードを押すと元の大きさに戻ります" : "カードを押すともっと大きくなります"}
          <br />
          カードの外を押すと閉じます
        </p>
      </div>
    </div>
  );

  return (
    <>
      <button
        type="button"
        className="art-open"
        onClick={() => setOpen(true)}
        aria-label={`${label}を大きく見る`}
      >
        <CardArtLarge card={card} side={shown} />
        <span className="art-open-hint" aria-hidden="true">
          押すと大きくなります
        </span>
      </button>

      {sideButtons("art-sides")}

      {mounted && open ? createPortal(overlay, document.body) : null}
    </>
  );
}
