"use client";

import { useEffect, useRef } from "react";

/**
 * 常に流れていて、指で左右に動かせる横流れ（2026-11-16 作り直し）。
 *
 * ユーザーの指定:
 *  - ふだんは左へ流れ続ける
 *  - 押した瞬間はゆっくりになる
 *  - 左にスライドしたら左へ、右にスライドしたら右へ流れる（はじいた勢いのあと、ふだんの速さに戻る。向きはそのまま）
 *
 * 1回目（同じ日）は「ふだんは CSS アニメーション、指で動かす間だけ JS」で作ったが、実機で「固まる・スライドしにくい」と
 * 言われた。CSS と JS の切り替え（animation を止める→再開）のところで止まりやすいので、ずっと JS で動かす形にした。
 * 前の失敗（カドソバ 2026-10-02）は毎フレーム scrollLeft を動かして重かったこと。ここは scrollLeft ではなく
 * transform（translate3d）を動かすだけなので、レイアウトの計算が起きず軽い。画面に見えていない間・タブが裏にある間は止める。
 *
 * 中身は同じ並びを2つ（copy 0・1）入れる。1つぶん動いたら最初と同じ見た目になるので、つなぎ目なく回り続ける。
 */
export function AutoMarquee({ seconds, children }: { seconds: number; children: React.ReactNode }) {
  const trackRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const box = track.parentElement as HTMLElement;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let half = track.scrollWidth / 2 || 1;
    // ふだんの速さ（px/秒）。1つぶんを seconds 秒で流す
    let cruise = half / seconds;
    let dir = -1; // -1 = 左へ、1 = 右へ
    let pos = 0;
    let v = reduce ? 0 : dir * cruise; // 今の速さ
    let holding = false; // 押している（まだ動かしていない）
    let dragging = false;
    let pointerId: number | null = null;
    let startX = 0;
    let basePos = 0;
    let lastX = 0;
    let lastT = 0;
    let fingerV = 0; // 指の速さ（px/秒）
    let suppressClick = false;
    let visible = true;
    let raf = 0;
    let prev = 0;

    const wrap = (p: number) => {
      let r = p % half;
      if (r > 0) r -= half;
      return r;
    };
    const apply = () => {
      track.style.transform = `translate3d(${pos}px, 0, 0)`;
    };

    const tick = (t: number) => {
      raf = 0;
      const dt = prev ? Math.min((t - prev) / 1000, 0.05) : 0;
      prev = t;
      if (!dragging) {
        // 押している間はゆっくり、離したら（はじいた勢いから）ふだんの速さへ、なめらかに近づける
        const target = reduce ? 0 : dir * cruise * (holding ? 0.15 : 1);
        const k = holding ? 10 : Math.abs(v) > cruise * 1.5 ? 2.5 : 6;
        v += (target - v) * Math.min(1, dt * k);
        pos = wrap(pos + v * dt);
        apply();
      }
      if (visible && !document.hidden) raf = requestAnimationFrame(tick);
    };
    const start = () => {
      if (!raf && visible && !document.hidden) {
        prev = 0;
        raf = requestAnimationFrame(tick);
      }
    };

    const onDown = (e: PointerEvent) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      pointerId = e.pointerId;
      startX = lastX = e.clientX;
      lastT = performance.now();
      basePos = pos;
      fingerV = 0;
      holding = true;
      dragging = false;
      suppressClick = false;
    };
    const onMove = (e: PointerEvent) => {
      if (pointerId !== e.pointerId) return;
      const now = performance.now();
      const dx = e.clientX - startX;
      if (!dragging) {
        if (Math.abs(dx) < 6) return;
        dragging = true;
        try {
          box.setPointerCapture(e.pointerId);
        } catch {
          /* 取れなくても動かせる */
        }
      }
      const step = now - lastT;
      if (step > 0) fingerV = fingerV * 0.6 + ((e.clientX - lastX) / step) * 1000 * 0.4;
      lastX = e.clientX;
      lastT = now;
      pos = wrap(basePos + dx);
      apply();
    };
    const end = () => {
      if (pointerId === null) return;
      pointerId = null;
      holding = false;
      if (dragging) {
        dragging = false;
        suppressClick = true;
        // はじいた向きに流す。ゆっくり離したときは、動かした向きに合わせる
        const moved = lastX - startX;
        const sign = Math.abs(fingerV) > 40 ? Math.sign(fingerV) : Math.sign(moved);
        if (sign !== 0) dir = sign;
        // はじいた勢いを少し残してから、ふだんの速さに戻る
        v = Math.max(-1500, Math.min(1500, Math.abs(fingerV) > 40 ? fingerV : dir * cruise));
      }
      start();
    };
    const onClick = (e: MouseEvent) => {
      if (suppressClick) {
        e.preventDefault();
        e.stopPropagation();
        suppressClick = false;
      }
    };
    const onDragStart = (e: DragEvent) => e.preventDefault();
    const onResize = () => {
      const ratio = pos / half;
      half = track.scrollWidth / 2 || 1;
      cruise = half / seconds;
      pos = wrap(ratio * half);
    };

    // 画面に見えていない間・タブが裏にある間は止める（電池と処理を食わないように）
    const io = new IntersectionObserver((entries) => {
      visible = entries.some((en) => en.isIntersecting);
      if (visible) start();
    });
    io.observe(box);
    const onVis = () => {
      if (!document.hidden) start();
    };

    box.addEventListener("pointerdown", onDown);
    box.addEventListener("pointermove", onMove);
    box.addEventListener("pointerup", end);
    box.addEventListener("pointercancel", end);
    box.addEventListener("lostpointercapture", end);
    box.addEventListener("click", onClick, true);
    box.addEventListener("dragstart", onDragStart);
    window.addEventListener("resize", onResize);
    document.addEventListener("visibilitychange", onVis);
    apply();
    start();
    return () => {
      if (raf) cancelAnimationFrame(raf);
      io.disconnect();
      box.removeEventListener("pointerdown", onDown);
      box.removeEventListener("pointermove", onMove);
      box.removeEventListener("pointerup", end);
      box.removeEventListener("pointercancel", end);
      box.removeEventListener("lostpointercapture", end);
      box.removeEventListener("click", onClick, true);
      box.removeEventListener("dragstart", onDragStart);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVis);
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
