"use client";

import { useRef } from "react";

/**
 * 横に自動で流れる並び。
 *
 * 同じ中身を2つ並べ、半分ぶん動いたら先頭に戻す。継ぎ目が見えない。
 * 押している間だけ止める（そうしないとカードを押せない）。ずっと流し続ける。
 * 動きを減らす設定の端末では止めたままにする（CSS側で指定）。
 */
export function Marquee({
  children,
  seconds = 60,
}: {
  children: React.ReactNode;
  /** 一周にかける秒数。長いほどゆっくり流れる */
  seconds?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);

  const hold = () => ref.current?.classList.add("paused");
  const release = () => ref.current?.classList.remove("paused");

  return (
    <div className="marquee" onPointerDown={hold} onPointerUp={release} onPointerCancel={release}>
      <div className="marquee-track" ref={ref} style={{ animationDuration: `${seconds}s` }}>
        <div className="marquee-copy">{children}</div>
        {/* 継ぎ目を作らないための複製。読み上げには渡さない */}
        <div className="marquee-copy" aria-hidden="true">
          {children}
        </div>
      </div>
    </div>
  );
}
