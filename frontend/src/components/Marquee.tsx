"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

/** 1秒あたり何px流すか。速すぎると読めず、遅すぎると止まって見える */
const SPEED = 42;

/** 並びの間隔（CSS の .marquee-copy の gap と揃える） */
const GAP = 12;

/**
 * 横に途切れずに流れる並び。
 *
 * 中身を必要な数だけ繰り返して、画面幅より確実に長くしてから流す。
 * 短いまま2つ並べただけだと、1周の途中で中身が尽きて空白が横切り、
 * 止まったように見える（パラレルが数枚しか無い日に実際に起きた）。
 *
 * 1コピーぶん（＋間隔）動いたら先頭に戻すので、継ぎ目は見えない。
 * 押している間だけ止める（そうしないとカードを押せない）。
 * 動きを減らす設定の端末では止めたままにする（CSS側で指定）。
 */
export function Marquee({ children }: { children: React.ReactNode }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const copyRef = useRef<HTMLDivElement>(null);

  // 画面幅を測るまでは最小の2つ。測ったあと必要な数まで増やす
  const [copies, setCopies] = useState(2);
  const [distance, setDistance] = useState(0);

  useLayoutEffect(() => {
    function measure() {
      const wrap = wrapRef.current;
      const copy = copyRef.current;
      if (!wrap || !copy) return;

      const one = copy.scrollWidth;
      if (one <= 0) return;

      // 1コピーぶん動く間、画面が中身で埋まっている必要がある。
      // 画面を覆うのに要る数 + 動くぶんの1つ、最低でも2つ。
      const needed = Math.max(2, Math.ceil(wrap.clientWidth / (one + GAP)) + 1);
      setCopies(needed);
      setDistance(one + GAP);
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
      if (one > 0) setDistance(one + GAP);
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

  const hold = () => trackRef.current?.classList.add("paused");
  const release = () => trackRef.current?.classList.remove("paused");

  return (
    <div className="marquee" ref={wrapRef} onPointerDown={hold} onPointerUp={release} onPointerCancel={release}>
      <div
        className="marquee-track"
        ref={trackRef}
        style={
          distance > 0
            ? {
                // 速さを一定に保つため、動く距離に合わせて時間を決める
                animationDuration: `${distance / SPEED}s`,
                ["--marquee-distance" as string]: `-${distance}px`,
              }
            : undefined
        }
      >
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
