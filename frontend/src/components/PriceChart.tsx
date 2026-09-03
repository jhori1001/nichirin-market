"use client";

import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { dayLabel } from "@/lib/format";
import type { PricePoint } from "@/lib/types";

type Row = {
  date: string;
  label: string;
  median: number | null;
  asking: number | null;
  buyback: number | null;
  samples: number;
};

export function PriceChart({ points }: { points: PricePoint[] }) {
  const rows: Row[] = points.map((p) => ({
    date: p.date,
    // date は "2026-08-31" とも "2026-08-31T00:00:00.000Z"（DB由来のDate）とも
    // 来うるので、文字列の切り出しではなく実際にパースして揃える
    label: dayLabel(p.date),
    median: p.median_price,
    asking: p.lowest_asking_price,
    buyback: p.surugaya_buy_price,
    samples: p.sample_count,
  }));

  // 実際に値が入っている系列だけを描く（空の凡例を出さないため）
  const has = {
    median: rows.some((r) => r.median !== null),
    asking: rows.some((r) => r.asking !== null),
    buyback: rows.some((r) => r.buyback !== null),
  };

  if (rows.length === 0) {
    return <div className="empty">この期間の価格データがまだありません。</div>;
  }

  // 1日ぶんしか無いと線が引けないので、点だけでも見えるようにする
  const singlePoint = rows.length === 1;

  return (
    <div style={{ width: "100%", height: 300 }}>
      <ResponsiveContainer>
        <LineChart data={rows} margin={{ top: 8, right: 12, bottom: 4, left: 4 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
          <XAxis
            dataKey="label"
            tick={{ fontSize: 11, fill: "var(--text-dim)" }}
            stroke="var(--border)"
            minTickGap={16}
          />
          <YAxis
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
            formatter={(value: number | string, name: string) => [
              typeof value === "number" ? `${value.toLocaleString("ja-JP")}円` : value,
              name,
            ]}
          />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          {has.median ? (
            <Line
              type="monotone"
              dataKey="median"
              name="成約中央値"
              stroke="var(--accent)"
              strokeWidth={2.5}
              dot={{ r: singlePoint ? 4 : 2 }}
              connectNulls
            />
          ) : null}
          {has.asking ? (
            <Line
              type="monotone"
              dataKey="asking"
              name="販売中の最安"
              stroke="#7a8496"
              strokeWidth={2}
              strokeDasharray="5 3"
              dot={{ r: singlePoint ? 4 : 2 }}
              connectNulls
            />
          ) : null}
          {has.buyback ? (
            <Line
              type="monotone"
              dataKey="buyback"
              name="駿河屋 買取"
              stroke="var(--down)"
              strokeWidth={2}
              strokeDasharray="4 3"
              dot={{ r: singlePoint ? 4 : 2 }}
              connectNulls
            />
          ) : null}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
