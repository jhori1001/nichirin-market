"use client";

import { MAX_QTY, useMyList } from "@/lib/mylist";

/**
 * 「持ってる」を記録するボタン。
 *
 * 0枚のうちは1つのボタン、1枚以上になると −/枚数/＋ の3つに変わる。
 *
 * 文字は短くしてある。カードのページではこのボタンが画像の下の
 * 細い列（スマホで160px）に入るので、長い文だと端が切れる。
 */
export function OwnStepper({ cardKey }: { cardKey: string }) {
  const { items, ready, setQty } = useMyList();
  const qty = items[cardKey] ?? 0;

  // 読み込む前と後で高さが変わると画面が跳ねるので、同じ形の空箱を置く
  if (!ready) {
    return <div className="own-stepper" aria-hidden="true" />;
  }

  if (qty === 0) {
    return (
      <div className="own-stepper">
        <button type="button" className="own-add" onClick={() => setQty(cardKey, 1)}>
          ＋ 持ってる
        </button>
      </div>
    );
  }

  return (
    <div className="own-stepper has">
      <button
        type="button"
        className="own-step"
        aria-label="1枚減らす"
        onClick={() => setQty(cardKey, qty - 1)}
      >
        −
      </button>
      <span className="own-qty">{qty}枚</span>
      <button
        type="button"
        className="own-step"
        aria-label="1枚増やす"
        disabled={qty >= MAX_QTY}
        onClick={() => setQty(cardKey, qty + 1)}
      >
        ＋
      </button>
    </div>
  );
}
