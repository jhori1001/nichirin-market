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

  // 実際に値が入っている系列だけを描く（空の凡例を出さないため）
  const has = {
    average: rows.some((r) => r.average !== null),
    asking: rows.some((r) => r.asking !== null),
    buyback: rows.some((r) => r.buyback !== null),
  };

  if (rows.length === 0) {
    return <div className="empty">この期間の価格データがまだありません。</div>;
  }

  // 1日ぶんしか無いと線が引けないので、点だけでも見えるようにする
  const singlePoint = rows.length === 1;

  // 「販売中の最安」は「成約平均」より値幅が大きく動きやすく（出品者が強気な
  // 値付けをしたときに跳ねる）、同じ軸で描くと成約平均のほうの上下が
  // 潰れて見える。主役の成約平均・買取価格と、参考値の最安を別軸にする。
  const priceValues = rows.flatMap((r) => [r.average, r.buyback]).filter(
    (v): v is number => v !== null,
  );
  const askingValues = rows.map((r) => r.asking).filter((v): v is number => v !== null);
  const priceDomain = tightDomain(priceValues);
  const askingDomain = tightDomain(askingValues);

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
            yAxisId="price"
            domain={priceDomain ?? ["auto", "auto"]}
            tick={{ fontSize: 11, fill: "var(--text-dim)" }}
            stroke="var(--border)"
            width={64}
            tickFormatter={(v: number) => `${v.toLocaleString("ja-JP")}`}
          />
          {/*
            販売中の最安だけの目盛り。表示は出さず、線の縮尺だけ独立させる。
            orientation を明示しないと、hide な軸が left 側の price 軸と
            同一視されて縮尺を奪われる（実データと違う位置に線が描かれる）。
          */}
          <YAxis
            yAxisId="asking"
            orientation="right"
            domain={askingDomain ?? ["auto", "auto"]}
            hide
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
          {has.average ? (
            <Line
              yAxisId="price"
              type="monotone"
              dataKey="average"
              name="成約平均"
              stroke="var(--accent)"
              strokeWidth={2.5}
              dot={{ r: singlePoint ? 4 : 2 }}
              connectNulls
            />
          ) : null}
          {has.asking ? (
            <Line
              yAxisId="asking"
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
              yAxisId="price"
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
