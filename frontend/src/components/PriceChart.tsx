"use client";

import { useState } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { dayLabel } from "@/lib/format";
import type { PricePoint } from "@/lib/types";

type SeriesKey = "average" | "asking" | "buyback";

const SERIES: Record<SeriesKey, { label: string; color: string }> = {
  average: { label: "平均値", color: "var(--accent)" },
  asking: { label: "最安値", color: "#7a8496" },
  buyback: { label: "駿河屋買取", color: "var(--down)" },
};

type Row = {
  date: string;
  label: string;
  average: number | null;
  asking: number | null;
  buyback: number | null;
  samples: number;
};

/**
 * Y軸の表示範囲。
 *
 * recharts の既定（domain未指定）は0を含む「きりのいい」範囲に広げがちで、
 * 実際の値動きが数百〜数千円でも軸いっぱいに対して線がほぼ平らに見えてしまう。
 * 実データの最小・最大にわずかな余白を付けるだけの範囲にして、変化を見やすくする。
 */
function tightDomain(values: number[]): [number, number] | undefined {
  if (values.length === 0) return undefined;
  const min = Math.min(...values);
  const max = Math.max(...values);
  if (min === max) {
    const pad = Math.max(min * 0.1, 100);
    return [Math.max(0, Math.round(min - pad)), Math.round(max + pad)];
  }
  const pad = (max - min) * 0.12;
  return [Math.max(0, Math.round(min - pad)), Math.round(max + pad)];
}

export function PriceChart({ points }: { points: PricePoint[] }) {
  const rows: Row[] = points.map((p) => ({
    date: p.date,
    // date は "2026-08-31" とも "2026-08-31T00:00:00.000Z"（DB由来のDate）とも
    // 来うるので、文字列の切り出しではなく実際にパースして揃える
    label: dayLabel(p.date),
    // 日次の平均成約価格（backend/app/services/daily_pricing.py が
    // 外れ値除去後の成約から毎日計算して daily_prices.average_price に保存済み）
    average: p.average_price,
    asking: p.lowest_asking_price,
    buyback: p.surugaya_buy_price,
    samples: p.sample_count,
  }));

  // データが入っている系列だけを切り替え候補にする
  const available = (Object.keys(SERIES) as SeriesKey[]).filter((key) =>
    rows.some((r) => r[key] !== null),
  );

  // シンプルさを優先し、常に1本だけ表示する（複数の値幅の違う線を重ねると
  // 変化の小さい線が潰れて見えるため）。既定は主役の成約平均。
  const [active, setActive] = useState<SeriesKey>(
    available.includes("average") ? "average" : (available[0] ?? "average"),
  );
  const shown = available.includes(active) ? active : (available[0] ?? "average");

  if (rows.length === 0) {
    return <div className="empty">この期間の価格データがまだありません。</div>;
  }
  if (available.length === 0) {
    return <div className="empty">この期間の価格データがまだありません。</div>;
  }

  // 1日ぶんしか無いと線が引けないので、点だけでも見えるようにする
  const singlePoint = rows.length === 1;
  const values = rows.map((r) => r[shown]).filter((v): v is number => v !== null);
  const domain = tightDomain(values);
  const series = SERIES[shown];

  return (
    <div>
      {available.length > 1 ? (
        <div className="segmented" style={{ marginBottom: 12 }}>
          {available.map((key) => (
            <button
              key={key}
              type="button"
              className={key === shown ? "active" : ""}
              onClick={() => setActive(key)}
            >
              {SERIES[key].label}
            </button>
          ))}
        </div>
      ) : null}

      <div style={{ width: "100%", height: 280 }}>
        <ResponsiveContainer>
          <LineChart data={rows} margin={{ top: 8, right: 12, bottom: 4, left: 4 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
            <XAxis
              dataKey="label"
              tick={{ fontSize: 11, fill: "var(--text-dim)" }}
              stroke="var(--border)"
              minTickGap={16}
            />
            <YAxis
              domain={domain ?? ["auto", "auto"]}
              tick={{ fontSize: 11, fill: "var(--text-dim)" }}
              stroke="var(--border)"
              width={64}
              tickFormatter={(v: number) => `${v.toLocaleString("ja-JP")}`}
            />
            <Tooltip
              contentStyle={{
                background: "var(--surface)",
                border: "1px solid var(--border)",
                borderRadius: 8,
                fontSize: 12,
                color: "var(--text)",
              }}
              labelStyle={{ color: "var(--text-dim)" }}
              formatter={(value: number | string) => [
                typeof value === "number" ? `${value.toLocaleString("ja-JP")}円` : value,
                series.label,
              ]}
            />
            <Line
              type="monotone"
              dataKey={shown}
              stroke={series.color}
              strokeWidth={2.5}
              dot={{ r: singlePoint ? 5 : 4, fill: series.color, strokeWidth: 0 }}
              activeDot={{ r: 6 }}
              connectNulls
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
