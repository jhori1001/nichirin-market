"use client";

import { useMemo, useState } from "react";
import { PriceChart } from "./PriceChart";
import { ErrorBox } from "./ErrorBox";
import type { PricePoint } from "@/lib/types";

/**
 * 価格推移の期間切り替え。
 *
 * 以前は期間タブが <Link> で、押すたびにサーバーへ行って画面が作り直されていた。
 * 1カードの履歴は多くても日数×3状態ぶんしかない小さなデータなので、
 * 全期間を最初にまとめて受け取り、切り替えはブラウザ側での絞り込みだけで済ませる。
 * これで再読み込みもスクロール位置の飛びも起きない。
 */

const RANGES: [string, string][] = [
  ["7d", "7日"],
  ["30d", "30日"],
  ["90d", "90日"],
  ["180d", "180日"],
  ["365d", "365日"],
];

const RANGE_DAYS: Record<string, number | null> = {
  "7d": 7,
  "30d": 30,
  "90d": 90,
  "180d": 180,
  "365d": 365,
  all: null,
};

/**
 * 日付を「1970年からの通日」に直す。
 * date は "2026-08-31" とも "2026-08-31T00:00:00.000Z" とも来るので、
 * 頭のYYYY-MM-DDだけ見て揃える（タイムゾーンでずれないようにするため）。
 */
function toDayNumber(value: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!m) return NaN;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86_400_000;
}

export function PriceSection({
  points,
  initialRange,
  error,
  accent,
}: {
  points: PricePoint[];
  initialRange: string;
  error?: string | null;
  /** 主役の線の色。カードのレアリティに合わせる。 */
  accent?: string;
}) {
  const [range, setRange] = useState(
    RANGES.some(([r]) => r === initialRange) ? initialRange : "30d",
  );

  const visible = useMemo(() => {
    const days = RANGE_DAYS[range];
    if (days == null || points.length === 0) return points;

    // 基準は「今日」ではなく最新のデータ日にする。
    // 更新が遅れている日でも「7日」が空にならないようにするため。
    const dayNumbers = points.map((p) => toDayNumber(p.date)).filter((n) => !Number.isNaN(n));
    if (dayNumbers.length === 0) return points;
    // 「7日間」の差は、ちょうど7日前と比べている。その日がグラフの左はしに入るよう、N+1 日分を出す
    // （2026-12-09、ユーザー指摘「7日間の表示おかしい」。7日分だと比べた日が見えず、数字とグラフが合わなかった）
    const since = Math.max(...dayNumbers) - days;

    return points.filter((p) => {
      const d = toDayNumber(p.date);
      return Number.isNaN(d) || d >= since;
    });
  }, [points, range]);

  function pick(value: string) {
    setRange(value);
    // 画面は作り直さず、URLの ?range= だけ合わせておく。
    // 共有したときや再読み込みしたときに同じ期間で開くようにするため。
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("range", value);
      window.history.replaceState(null, "", url.toString());
    }
  }

  return (
    <div className="panel price-panel">
      {error ? <ErrorBox error={error} /> : <PriceChart points={visible} accent={accent} />}

      {/* 期間タブはグラフの下。押しても画面は作り直さない */}
      <div className="range-tabs">
        {RANGES.map(([value, label]) => (
          <button
            key={value}
            type="button"
            className={value === range ? "active" : ""}
            onClick={() => pick(value)}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
