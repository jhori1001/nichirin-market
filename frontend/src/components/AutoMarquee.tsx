"use client";

import { useEffect, useRef } from "react";

/**
 * 常に流れていて、指で左右にスライドもできる横流れ（2026-11-16、ユーザー指示
 * 「指で戻れるようにしたい。常に流れているように・スライドしたら戻れるように。前やって失敗した」）。
 *
 * 前の失敗（カドソバ 2026-10-02 の記録）: 毎フレーム JS で scrollLeft を動かしていて、画像の読み込みと
 * メインスレッドを取り合い、重い・カクつく原因になった。そこで CSS の transform アニメーション（コンポジタ側で動く）
 * にしたが、指では動かせなくなっていた。
 *
 * ここでは両方の良いところを使う。
 *  - ふだんは今までどおり CSS アニメーション（JS のループ無し）
 *  - 指で横に動かしたときだけアニメーションを止め、指の動きに合わせて transform を動かす
 *  - 指を離したら、その位置からアニメーションを再開する（animation-delay を負にして途中から始める）。
 *    pointercancel（縦スクロールに切り替わったとき）や lostpointercapture でも必ず再開するので、止まったままにならない
 *  - 少し触っただけ（6px 未満）なら、ふつうのタップとしてカードを開く
 *
 * 中身は同じ並びを2つ（copy 0・1）入れる。1つぶん（-50%）動いたら最初と同じ見た目になるのでつなぎ目が見えない。
 */
export function AutoMarquee({ seconds, children }: { seconds: number; children: React.ReactNode }) {
  const trackRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const box = track.parentElement as HTMLElement;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let startX = 0;
    let baseX = 0;
    let x = 0;
    let pointerId: number | null = null;
    let dragging = false;
    let suppressClick = false;

    const half = () => track.scrollWidth / 2 || 1;
    // (-half, 0] に収める（左右どちらに動かしても、つなぎ目なく回り続ける）
    const wrap = (v: number) => {
      const h = half();
      let r = v % h;
      if (r > 0) r -= h;
      return r;
    };
    const currentX = () => {
      const t = getComputedStyle(track).transform;
      if (!t || t === "none") return 0;
      return new DOMMatrixReadOnly(t).m41;
    };
    const resume = () => {
      const h = half();
      const fraction = Math.min(Math.max(-x / h, 0), 1);
      track.style.transform = "";
      // その位置から流れ直す（途中から始めるために delay を負にする）
      track.style.animation = reduce
        ? "none"
        : `auto-marquee-scroll ${seconds}s linear ${-fraction * seconds}s infinite`;
      if (reduce) track.style.transform = `translateX(${x}px)`;
    };
    const end = () => {
      if (pointerId === null) return;
      pointerId = null;
      if (dragging) {
        dragging = false;
        suppressClick = true;
        resume();
      }
    };

    const onDown = (e: PointerEvent) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      pointerId = e.pointerId;
      startX = e.clientX;
      baseX = currentX();
      x = baseX;
      dragging = false;
      suppressClick = false;
    };
    const onMove = (e: PointerEvent) => {
      if (pointerId !== e.pointerId) return;
      const dx = e.clientX - startX;
      if (!dragging) {
        if (Math.abs(dx) < 6) return;
        dragging = true;
        track.style.animation = "none";
        try {
          box.setPointerCapture(e.pointerId);
        } catch {
          /* 取れなくても動かすことはできる */
        }
      }
      x = wrap(baseX + dx);
      track.style.transform = `translateX(${x}px)`;
    };
    // 動かしたあとの「指を離した」で、カードのリンクが開かないようにする
    const onClick = (e: MouseEvent) => {
      if (suppressClick) {
        e.preventDefault();
        e.stopPropagation();
        suppressClick = false;
      }
    };
    // リンクの画像をつかんで引っぱると、ブラウザの「画像のドラッグ」が始まって指の動きが取れなくなる
    const onDragStart = (e: DragEvent) => e.preventDefault();

    box.addEventListener("pointerdown", onDown);
    box.addEventListener("pointermove", onMove);
    box.addEventListener("pointerup", end);
    box.addEventListener("pointercancel", end);
    box.addEventListener("lostpointercapture", end);
    box.addEventListener("click", onClick, true);
    box.addEventListener("dragstart", onDragStart);
    return () => {
      box.removeEventListener("pointerdown", onDown);
      box.removeEventListener("pointermove", onMove);
      box.removeEventListener("pointerup", end);
      box.removeEventListener("pointercancel", end);
      box.removeEventListener("lostpointercapture", end);
      box.removeEventListener("click", onClick, true);
      box.removeEventListener("dragstart", onDragStart);
    };
  }, [seconds]);

  return (
    <div className="auto-marquee">
      <div ref={trackRef} className="auto-marquee-track">
        {children}
      </div>
    </div>
  );
}
