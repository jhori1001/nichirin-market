"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

/** 1秒あたり何px流すか。速すぎると読めず、遅すぎると止まって見える */
const SPEED = 42;

/** 並びの間隔（CSS の .marquee-copy の gap と揃える） */
const GAP = 12;

/** これ以上動かしたら「スライドさせた」とみなす距離（px） */
const DRAG_THRESHOLD = 6;

/**
 * 横に途切れずに流れる並び。指やマウスで掴んで動かせる。
 *
 * 以前は CSS のアニメーションで動かしていたので、指で触っても動かせず、
 * 通り過ぎたカードに戻れなかった。中身をそのまま横スクロールの箱にして、
 * 自動で少しずつスクロールさせる形に変えた。掴んでいる間は自動を止め、
 * 離すとまた流れ出す。
 *
 * 中身は必要な数だけ繰り返して、画面幅より確実に長くしてある。
 * 1コピーぶん進んだら位置を戻すので、右にも左にも終わりが無い。
 * 動きを減らす設定の端末では、自動では流さない（手では動かせる）。
 */
export function Marquee({ children }: { children: React.ReactNode }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const copyRef = useRef<HTMLDivElement>(null);

  // 画面幅を測るまでは最小の3つ。測ったあと必要な数まで増やす
  const [copies, setCopies] = useState(3);
  // 1コピーぶんの長さ。ここまで進んだら位置を戻す
  const cycle = useRef(0);

  // 掴んでいる間は自動を止める
  const pressed = useRef(false);
  const dragging = useRef(false);
  const startX = useRef(0);
  const startScroll = useRef(0);
  // スライドさせたあとの指離しでカードを開かないようにするための印
  const moved = useRef(false);
  const clearTimer = useRef<number | null>(null);

  useLayoutEffect(() => {
    function measure() {
      const wrap = wrapRef.current;
      const copy = copyRef.current;
      if (!wrap || !copy) return;

      const one = copy.scrollWidth;
      if (one <= 0) return;

      // 画面を覆うのに要る数 + 前後に1つずつ。左へ戻したときも空白が出ない
      const needed = Math.max(3, Math.ceil(wrap.clientWidth / (one + GAP)) + 2);
      setCopies(needed);
      cycle.current = one + GAP;

      // 左へ戻せるよう、最初は1コピーぶん進んだ位置から始める
      if (wrap.scrollLeft === 0) wrap.scrollLeft = cycle.current;
    }

    measure();
    const wrap = wrapRef.current;
    if (!wrap) return;
    const observer = new ResizeObserver(measure);
    observer.observe(wrap);
    return () => observer.disconnect();
  }, [children]);

  // 画像が読み終わると幅が変わるので、そのあとにもう一度測る
  useEffect(() => {
    const copy = copyRef.current;
    if (!copy) return;
    const images = Array.from(copy.querySelectorAll("img"));
    const pending = images.filter((img) => !img.complete);
    if (pending.length === 0) return;

    let done = 0;
    const onLoad = () => {
      done += 1;
      if (done < pending.length) return;
      const one = copy.scrollWidth;
      if (one > 0) cycle.current = one + GAP;
    };
    for (const img of pending) {
      img.addEventListener("load", onLoad, { once: true });
      img.addEventListener("error", onLoad, { once: true });
    }
    return () => {
      for (const img of pending) {
        img.removeEventListener("load", onLoad);
        img.removeEventListener("error", onLoad);
      }
    };
  }, [children, copies]);

  // 自動で少しずつ流す。掴んでいる間は止める
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    let frame = 0;
    let last = performance.now();
    // 1フレームで進む量は 42px/秒 × 1/60秒 ≒ 0.7px しかない。
    // ブラウザは scrollLeft を整数に丸めることがあり、0.7px ずつ足すと
    // 毎回0に戻されて、いつまでも動かなかった（パラレルの横流れが止まっていた）。
    // 端数はここに貯めて、1px以上たまったぶんだけ動かす。
    let carry = 0;

    function step(now: number) {
      const delta = Math.min(now - last, 100) / 1000;
      last = now;
      const el = wrapRef.current;
      if (el && !pressed.current) {
        carry += SPEED * delta;
        const whole = Math.floor(carry);
        if (whole >= 1) {
          el.scrollLeft += whole;
          carry -= whole;
        }
      }
      wrapAround();
      frame = window.requestAnimationFrame(step);
    }

    frame = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(frame);
  }, [copies]);

  /** 端まで行ったら、同じ絵柄の位置へ黙って移す。左右どちらにも終わりが無い */
  function wrapAround() {
    const el = wrapRef.current;
    const one = cycle.current;
    if (!el || one <= 0) return;
    if (el.scrollLeft >= one * 2) el.scrollLeft -= one;
    else if (el.scrollLeft <= 0) el.scrollLeft += one;
  }

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    // 指はブラウザ標準のスワイプに任せる。横取りすると縦スクロールまで拾う
    if (e.pointerType !== "mouse") {
      pressed.current = true;
      return;
    }
    const el = wrapRef.current;
    if (!el) return;
    if (clearTimer.current !== null) window.clearTimeout(clearTimer.current);
    pressed.current = true;
    dragging.current = false;
    moved.current = false;
    startX.current = e.clientX;
    startScroll.current = el.scrollLeft;
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const el = wrapRef.current;
    if (!pressed.current || !el || e.pointerType !== "mouse") return;
    const dx = e.clientX - startX.current;

    // 実際に動かし始めてから掴む。押した瞬間に掴むと、離したときの
    // クリックがカードに届かなくなる
    if (!dragging.current) {
      if (Math.abs(dx) <= DRAG_THRESHOLD) return;
      dragging.current = true;
      moved.current = true;
      el.setPointerCapture(e.pointerId);
    }
    el.scrollLeft = startScroll.current - dx;
    wrapAround();
  }

  function endDrag(e: React.PointerEvent<HTMLDivElement>) {
    pressed.current = false;
    const el = wrapRef.current;
    if (!el || !dragging.current) return;
    dragging.current = false;
    if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);

    // 指を離した直後の click を1回だけ止める。並びの外で終わると click 自体が
    // 飛んでこないので、印は必ず自分で消す
    if (moved.current) {
      if (clearTimer.current !== null) window.clearTimeout(clearTimer.current);
      clearTimer.current = window.setTimeout(() => {
        moved.current = false;
        clearTimer.current = null;
      }, 0);
    }
  }

  function onClickCapture(e: React.MouseEvent<HTMLDivElement>) {
    if (!moved.current) return;
    e.preventDefault();
    e.stopPropagation();
  }

  useEffect(() => {
    return () => {
      if (clearTimer.current !== null) window.clearTimeout(clearTimer.current);
    };
  }, []);

  return (
    <div
      className="marquee"
      ref={wrapRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onPointerLeave={endDrag}
      onClickCapture={onClickCapture}
      onDragStart={(e) => e.preventDefault()}
      onScroll={wrapAround}
    >
      <div className="marquee-track">
        {Array.from({ length: copies }).map((_, i) => (
          <div
            key={i}
            className="marquee-copy"
            ref={i === 0 ? copyRef : undefined}
            // 読み上げに同じ中身を何度も渡さない
            aria-hidden={i === 0 ? undefined : true}
          >
            {children}
          </div>
        ))}
      </div>
    </div>
  );
}
