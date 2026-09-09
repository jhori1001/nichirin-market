"use client";

import { useRef } from "react";

/** これ以上動かしたら「スライドさせた」とみなす距離（px）。
 *  カードを押したつもりの微妙な手ぶれでリンクが無効にならないよう、少し余裕を持たせる。 */
const DRAG_THRESHOLD = 6;

/**
 * 横スクロールの並び。
 *
 * 指で触れる端末はそのままスワイプできる。マウスはスクロールバーを
 * 隠しているため掴む場所が無いので、押したまま左右に動かすと動くようにする。
 */
export function Carousel({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  // 押した位置と、そのときのスクロール量
  const startX = useRef(0);
  const startScroll = useRef(0);
  const dragging = useRef(false);
  // スライドさせたあとの指離しでリンクを開かないようにするための印
  const moved = useRef(false);

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    // 指はブラウザ標準のスワイプに任せる。ここで横取りすると
    // 縦スクロールまで拾ってしまい、ページが動かなくなる。
    if (e.pointerType !== "mouse") return;
    const el = ref.current;
    if (!el) return;
    dragging.current = true;
    moved.current = false;
    startX.current = e.clientX;
    startScroll.current = el.scrollLeft;
    el.setPointerCapture(e.pointerId);
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const el = ref.current;
    if (!dragging.current || !el) return;
    const dx = e.clientX - startX.current;
    if (Math.abs(dx) > DRAG_THRESHOLD) moved.current = true;
    el.scrollLeft = startScroll.current - dx;
  }

  function endDrag(e: React.PointerEvent<HTMLDivElement>) {
    const el = ref.current;
    if (!dragging.current || !el) return;
    dragging.current = false;
    if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
  }

  function onClickCapture(e: React.MouseEvent<HTMLDivElement>) {
    // スライドの終わりでカードのリンクが開いてしまうのを止める
    if (!moved.current) return;
    e.preventDefault();
    e.stopPropagation();
    moved.current = false;
  }

  return (
    <div
      className="rank-carousel"
      ref={ref}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onClickCapture={onClickCapture}
      onDragStart={(e) => e.preventDefault()}
    >
      {children}
    </div>
  );
}
