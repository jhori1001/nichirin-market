"use client";

import { useState } from "react";
import type { CardSummary } from "@/lib/types";
import { CardArtLarge } from "@/components/CardThumb";

/**
 * 表と裏を切り替えられるカード画像。
 *
 * 効果や能力の文はカードの裏面に刷られていて、KONAMI公式は表と裏の
 * どちらも公開している。文字だけを別に持つと1枚ずつ手で入れることになり、
 * 誤字も入る。刷られているものをそのまま見せる。
 *
 * 裏面が無いカードでは、切り替えのボタン自体を出さない。
 */
export function CardArtFlip({
  card,
}: {
  card: Pick<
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
}) {
  const [side, setSide] = useState<"front" | "back">("front");
  const hasBack = Boolean(card.image_back_url);

  return (
    <>
      <CardArtLarge card={card} side={hasBack ? side : "front"} />

      {hasBack ? (
        <div className="art-sides">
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
      ) : null}
    </>
  );
}
