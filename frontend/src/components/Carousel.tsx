"use client";

import { useEffect, useRef, useState } from "react";

/**
 * 横スクロールの並び。
 *
 * スクロールバーを隠しているので、マウスだと動かせるように見えない。
 * 端にいないときだけ矢印を出す。指で触れる端末では矢印は出さない
 * （スワイプで動かせるうえ、矢印が中身に重なるため）。
 */
export function Carousel({
  children,
  /** 1枚ずつ止めたい並びに "snap-one" を渡す */
  variant,
}: {
  children: React.ReactNode;
  variant?: "snap-one";
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [atStart, setAtStart] = useState(true);
  const [atEnd, setAtEnd] = useState(true);

  function update() {
    const el = ref.current;
    if (!el) return;
    // 端数の丸めでボタンが消えないよう、1pxの余裕を見る
    setAtStart(el.scrollLeft <= 1);
    setAtEnd(el.scrollLeft + el.clientWidth >= el.scrollWidth - 1);
  }

  useEffect(() => {
    update();
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  function scrollBy(dir: 1 | -1) {
    const el = ref.current;
    if (!el) return;
    // 1画面ぶんより少し少なく動かす。次に何があるか見えたままになる
    el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: "smooth" });
  }

  return (
    <div className="carousel">
      <div className={`rank-carousel ${variant ?? ""}`} ref={ref} onScroll={update}>
        {children}
      </div>

      {!atStart ? (
        <button
          type="button"
          className="carousel-nav prev"
          onClick={() => scrollBy(-1)}
          aria-label="前へ"
        >
          ‹
        </button>
      ) : null}
      {!atEnd ? (
        <button
          type="button"
          className="carousel-nav next"
          onClick={() => scrollBy(1)}
          aria-label="次へ"
        >
          ›
        </button>
      ) : null}
    </div>
  );
}
