"use client";

import { useEffect, useRef } from "react";

/**
 * 常に流れていて、指で左右に動かせる横流れ（2026-11-16、3回目の作り）。
 *
 * ユーザーの指定:
 *  - ふだんは左へ流れ続ける
 *  - 押した瞬間はゆっくりになる
 *  - 左にスライドしたら左へ、右にスライドしたら右へ流れる
 *
 * これまで:
 *  1. CSS アニメーション＋指で動かす間だけ JS → 切り替えのところで「固まる」
 *  2. ずっと JS（requestAnimationFrame）で transform → 「スムーズではない」。ホームはグラフの描画などで
 *     メインスレッドが忙しく、1コマずつ JS で動かすとそのたびに引っかかる
 *  3. ここ: Web Animations API（element.animate）。動き自体はブラウザの描画側（コンポジタ）が進めるので、
 *     メインスレッドが忙しくてもなめらか。JS は速さ（playbackRate）と位置（currentTime）を変えるだけ。
 *     - 押したら速さを0.15倍に（止めない）
 *     - 指で動かす間は一時停止して、指の位置に合わせて currentTime を送る
 *     - 離したら、はじいた向き・勢いで流し直し、短い時間でふだんの速さへ戻す（右へはじけば逆再生で右へ流れ続ける）
 *
 * 気をつけること: スマホでは指を置いた時点でブラウザがリンク（カード）に指を結び付けていて、こちらで setPointerCapture
 * すると、そのリンク側で lostpointercapture が出る。それを「指を離した」と扱うと、動かし始めた直後に操作が終わってしまう
 * （1・2回目の「固まる・スライドしにくい」の原因。2026-11-16 にタッチで再現して確かめた）。終わりは pointerup・pointercancel だけで見る。
 *
 * 中身は同じ並びを2つ（copy 0・1）入れる。-50% 動いたら最初と同じ見た目なので、つなぎ目なく回り続ける。
 */
export function AutoMarquee({ seconds, children }: { seconds: number; children: React.ReactNode }) {
  const trackRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const track = trackRef.current;
    if (!track || typeof track.animate !== "function") return;
    const box = track.parentElement as HTMLElement;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const D = seconds * 1000;
    // 逆再生（右へ流す）で 0 を下回って終わらないよう、ずっと先の時刻から始める
    const FAR = D * 100000;

    const anim = track.animate([{ transform: "translate3d(0,0,0)" }, { transform: "translate3d(-50%,0,0)" }], {
      duration: D,
      iterations: Infinity,
      easing: "linear",
    });
    anim.currentTime = FAR;

    let dir = 1; // 1 = 左へ、-1 = 右へ（再生の向き）
    const setRate = (r: number) => {
      const a = anim as Animation & { updatePlaybackRate?: (r: number) => void };
      if (a.updatePlaybackRate) a.updatePlaybackRate(r);
      else anim.playbackRate = r;
    };
    setRate(reduce ? 0 : dir);

    const halfPx = () => track.scrollWidth / 2 || 1;
    const now = () => Number(anim.currentTime ?? FAR);

    let pointerId: number | null = null;
    let startX = 0;
    let baseTime = 0;
    let lastX = 0;
    let lastT = 0;
    let fingerV = 0; // 指の速さ px/秒（右が正）
    let dragging = false;
    let suppressClick = false;
    let decay = 0;

    const stopDecay = () => {
      if (decay) cancelAnimationFrame(decay);
      decay = 0;
    };
    // はじいた勢い（rate）から、ふだんの速さ（dir）へ 0.8 秒かけて戻す。JS が動くのはこの短い間だけ
    const easeTo = (from: number) => {
      stopDecay();
      const target = reduce ? 0 : dir;
      const t0 = performance.now();
      const step = (t: number) => {
        const k = Math.min(1, (t - t0) / 800);
        const e = 1 - Math.pow(1 - k, 3);
        setRate(from + (target - from) * e);
        decay = k < 1 ? requestAnimationFrame(step) : 0;
      };
      decay = requestAnimationFrame(step);
    };

    const onDown = (e: PointerEvent) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      stopDecay();
      pointerId = e.pointerId;
      startX = lastX = e.clientX;
      lastT = performance.now();
      fingerV = 0;
      dragging = false;
      suppressClick = false;
      // 押した瞬間はゆっくり
      if (!reduce) setRate(dir * 0.15);
    };
    const onMove = (e: PointerEvent) => {
      if (pointerId !== e.pointerId) return;
      const dx = e.clientX - startX;
      if (!dragging) {
        if (Math.abs(dx) < 6) return;
        dragging = true;
        baseTime = now();
        anim.pause();
        try {
          box.setPointerCapture(e.pointerId);
        } catch {
          /* 取れなくても動かせる */
        }
      }
      const t = performance.now();
      const step = t - lastT;
      if (step > 0) fingerV = fingerV * 0.6 + ((e.clientX - lastX) / step) * 1000 * 0.4;
      lastX = e.clientX;
      lastT = t;
      // 指を右へ動かす（dx>0）＝ 並びは右へ ＝ 時刻を戻す
      anim.currentTime = baseTime - (dx / halfPx()) * D;
    };
    const end = () => {
      if (pointerId === null) return;
      pointerId = null;
      if (!dragging) {
        // 押しただけ（タップ）なら、ふだんの速さへ戻す
        easeTo(dir * 0.15);
        return;
      }
      dragging = false;
      suppressClick = true;
      const cruisePx = halfPx() / seconds; // ふだんの速さ px/秒
      const moved = lastX - startX;
      // 指を左へ（fingerV<0）＝ 左へ流す ＝ 正の再生
      const sign = Math.abs(fingerV) > 40 ? -Math.sign(fingerV) : -Math.sign(moved);
      if (sign !== 0) dir = sign;
      const fling = Math.abs(fingerV) > 40 ? Math.max(-25, Math.min(25, -fingerV / cruisePx)) : dir;
      anim.play();
      setRate(reduce ? 0 : fling);
      easeTo(reduce ? 0 : fling);
    };
    const onClick = (e: MouseEvent) => {
      if (suppressClick) {
        e.preventDefault();
        e.stopPropagation();
        suppressClick = false;
      }
    };
    const onDragStart = (e: DragEvent) => e.preventDefault();

    box.addEventListener("pointerdown", onDown);
    box.addEventListener("pointermove", onMove);
    box.addEventListener("pointerup", end);
    box.addEventListener("pointercancel", end);
    box.addEventListener("click", onClick, true);
    box.addEventListener("dragstart", onDragStart);
    return () => {
      stopDecay();
      anim.cancel();
      box.removeEventListener("pointerdown", onDown);
      box.removeEventListener("pointermove", onMove);
      box.removeEventListener("pointerup", end);
      box.removeEventListener("pointercancel", end);
      box.removeEventListener("click", onClick, true);
      box.removeEventListener("dragstart", onDragStart);
    };
  }, [seconds]);

  return (
    <div className="auto-marquee">
      <div ref={trackRef} className="auto-marquee-track" style={{ animation: "none", willChange: "transform" }}>
        {children}
      </div>
    </div>
  );
}
