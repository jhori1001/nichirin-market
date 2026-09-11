"use client";

import { MAX_QTY, useMyList } from "@/lib/mylist";

/**
 * 「持っている」を記録するボタン。
 *
 * 0枚のうちは1つのボタン、1枚以上になると −/枚数/＋ の3つに変わる。
 * 一覧のタイルの中（tile）と、詳細ページの本文（full）で大きさを変える。
 *
 * 一覧ではカード全体がリンクになっているので、押したときに
 * カードのページへ飛ばないよう、ここで伝わるのを止めている。
 */
export function OwnStepper({
  cardKey,
  variant = "full",
}: {
  cardKey: string;
  variant?: "full" | "tile";
}) {
  const { items, ready, setQty } = useMyList();
  const qty = items[cardKey] ?? 0;

  /** リンクの中に置くので、押しても移動させない */
  function stop(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
  }

  // 読み込む前と後で高さが変わると画面が跳ねるので、同じ形の空箱を置く
  if (!ready) {
    return <div className={`own-stepper ${variant}`} aria-hidden="true" />;
  }

  if (qty === 0) {
    return (
      <div className={`own-stepper ${variant}`}>
        <button
          type="button"
          className="own-add"
          onClick={(e) => {
            stop(e);
            setQty(cardKey, 1);
          }}
        >
          {variant === "tile" ? "＋ 持ってる" : "＋ 持っているカードに追加"}
        </button>
      </div>
    );
  }

  return (
    <div className={`own-stepper ${variant} has`}>
      <button
        type="button"
        className="own-step"
        aria-label="1枚減らす"
        onClick={(e) => {
          stop(e);
          setQty(cardKey, qty - 1);
        }}
      >
        −
      </button>
      <span className="own-qty">{qty}枚</span>
      <button
        type="button"
        className="own-step"
        aria-label="1枚増やす"
        disabled={qty >= MAX_QTY}
        onClick={(e) => {
          stop(e);
          setQty(cardKey, qty + 1);
        }}
      >
        ＋
      </button>
    </div>
  );
}
