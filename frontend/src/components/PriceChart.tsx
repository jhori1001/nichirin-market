"use client";

import { useEffect, useId, useState } from "react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { dayLabel } from "@/lib/format";
import type { PricePoint } from "@/lib/types";

type SeriesKey = "askingAvg" | "average" | "asking" | "buyback";

const LABELS: Record<SeriesKey, string> = {
  askingAvg: "販売中の平均",
  average: "取引平均",
  asking: "販売中の最安",
  buyback: "駿河屋買取",
};

/**
 * 最初から見せる線。
 *
 * 売れた出品の検出が1日0〜1件しかなく、成約の平均だけでは線が引けない
 * カードが多かったので、販売中の出品の平均を主役にした。
 * 成約の平均は凡例から重ねて見られる。
 */
const PRIMARY: SeriesKey = "askingAvg";

/** 主役の線の色。指定が無ければサイトのアクセント色。 */
const DEFAULT_ACCENT = "#d63b4a";

const ORDER: SeriesKey[] = ["askingAvg", "average", "asking", "buyback"];

type Row = {
  date: string;
  label: string;
  askingAvg: number | null;
  average: number | null;
  asking: number | null;
  buyback: number | null;
  samples: number;
};

/** 目盛りの間隔として使う「きりのいい数」に丸める（1, 2, 2.5, 5 の桁上げ）。 */
function niceStep(rough: number): number {
  const exp = Math.floor(Math.log10(rough));
  const base = Math.pow(10, exp);
  const n = rough / base;
  if (n <= 1) return 1 * base;
  if (n <= 2) return 2 * base;
  if (n <= 2.5) return 2.5 * base;
  if (n <= 5) return 5 * base;
  return 10 * base;
}

/**
 * Y軸の範囲と目盛り。
 *
 * recharts の既定（domain未指定）は0を含む範囲に広げがちで、
 * 実際の値動きが数百〜数千円でも軸いっぱいに対して線がほぼ平らに見えてしまう。
 * かといって実データの最小・最大をそのまま使うと目盛りが 652,240円 のような
 * 半端な数字になって読みにくい。データの範囲に合わせつつ、
 * 目盛りは 50,000 や 500 といったきりのいい数に載せる。
 */
export function niceScale(
  values: number[],
): { domain: [number, number]; ticks: number[] } | undefined {
  if (values.length === 0) return undefined;
  const min = Math.min(...values);
  const max = Math.max(...values);

  // 全部同じ値でも線が真ん中に来るように、上下へ広げる
  const spread = max === min ? Math.max(Math.abs(min) * 0.2, 100) : max - min;
  const step = niceStep(spread / 4);

  const lo = Math.max(0, Math.floor((min - spread * 0.1) / step) * step);
  const hi = Math.ceil((max + spread * 0.1) / step) * step;

  const ticks: number[] = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Math.round(v));
  return { domain: [lo, hi], ticks };
}

/** 狭い枠で使う目盛りの書き方。「12,000円」は入らないので「1.2万」にする。 */
export function shortYen(v: number): string {
  if (v >= 10000) {
    const man = v / 10000;
    return `${man >= 10 ? Math.round(man) : man.toFixed(1)}万`;
  }
  return v.toLocaleString("ja-JP");
}

/**
 * 画面が狭いときだけ true。
 *
 * 目盛りの幅は recharts が中で決めるので、CSS では縮められない。
 * 2枚並べたタイルの中に入るグラフだけ、軸を細くするために使う。
 * dense が false のグラフ（詳細ページなど）では一切効かせない。
 */
export function useNarrow(enabled: boolean): boolean {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    const mq = window.matchMedia("(max-width: 719px)");
    const apply = () => setNarrow(mq.matches);
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [enabled]);
  return enabled && narrow;
}

export function PriceChart({
  points,
  accent = DEFAULT_ACCENT,
  showLegend = true,
  dense = false,
}: {
  points: PricePoint[];
  /** 主役の線の色。カードのレアリティに合わせて変える使い方を想定。 */
  accent?: string;
  /** 線の出し分けボタン。ホームのタイルのように小さい枠では出さない */
  showLegend?: boolean;
  /** 2枚並べたタイルの中など、横幅が半分しか無い場所に置くとき */
  dense?: boolean;
}) {
  const narrow = useNarrow(dense);
  const colorOf: Record<SeriesKey, string> = {
    askingAvg: accent,
    average: "#1f7ea8",
    asking: "#8b93a3",
    buyback: "#3f8f6b",
  };

  // SVGのグラデーションIDはページ内で一意でないと、
  // 同じ画面に複数のグラフを置いたとき先に定義されたものに引きずられる。
  const uid = useId().replace(/:/g, "");
  const fillId = (key: SeriesKey) => `fill-${uid}-${key}`;

  const rows: Row[] = points.map((p) => ({
    date: p.date,
    // date は "2026-08-31" とも "2026-08-31T00:00:00.000Z"（DB由来のDate）とも
    // 来うるので、文字列の切り出しではなく実際にパースして揃える
    label: dayLabel(p.date),
    askingAvg: p.average_asking_price ?? null,
    // 日次の平均取引価格（backend/app/services/daily_pricing.py が
    // 外れ値除去後の取引から毎日計算して daily_prices.average_price に保存済み）
    average: p.average_price,
    asking: p.lowest_asking_price,
    buyback: p.surugaya_buy_price,
    samples: p.sample_count,
  }));

  // データが入っている系列だけを凡例に出す
  const available = ORDER.filter((key) => rows.some((r) => r[key] !== null));

  // 凡例で1本ずつオンオフする。既定は主役の販売中の平均だけ。
  // （値幅の違う線を最初から重ねると、変化の小さい線が潰れて見えるため）
  const [off, setOff] = useState<Partial<Record<SeriesKey, boolean>>>({
    average: true,
    asking: true,
    buyback: true,
  });

  // 線として引けるのは、値が2点以上ある系列だけ（1日しか無いときは1点で足りる）。
  // 主役の販売中の平均が1点しか無いカードで、点1つだけの見えないグラフに
  // なっていた（サポートカードは売れた価格なら12日ぶんあるのに描かれなかった）。
  // 選んでいる線が引けなければ、引ける線のうち先頭の1本を出す
  const pointsOf = (key: SeriesKey) => rows.filter((r) => r[key] !== null).length;
  // 線が引ける（2点以上ある）系列を優先する。どれも1点しか無いときは、
  // 1点でも丸として出す。以前は「行が2日ぶん以上あるのに、値が1日にしか
  // 入っていない」系列を捨てていたので、出たばかりの2弾のカードなどで
  // 「データがまだありません」になり、グラフが空になっていた。
  const lines = available.filter((key) => pointsOf(key) >= 2);
  const drawable = lines.length > 0 ? lines : available.filter((key) => pointsOf(key) >= 1);
  const picked = drawable.filter((key) => !off[key]);
  const shown = picked.length > 0 ? picked : drawable.slice(0, 1);

  if (rows.length === 0 || available.length === 0 || shown.length === 0) {
    return <div className="empty">この期間の価格データがまだありません。</div>;
  }

  // 1日ぶんしか無いと線が引けないので、点だけでも見えるようにする
  // 描く系列がどれも1点しか持っていないなら、線にならないので丸を大きく出す
  const singlePoint = shown.every((key) => pointsOf(key) <= 1);

  // 横軸は、いま描いている線に値が入っている最初の日から最後の日までにする。
  // 「販売中の平均」は 9/7 ごろから記録し始めたので、それより前の日は
  // 行はあっても値が空。行をそのまま並べると、線の無い日が左に
  // 空白として残っていた。途中の抜けはそのまま（線はつないで引く）。
  //
  // 開始側は shown（いま選んで描いている線）だけで見る。available（どれか
  // 1本でも値がある）まで広げると、無関係な系列が遠い昔にぽつんと持つ値まで
  // 拾って始点を早めてしまい、逆側に大きな空白ができていた
  // （2026-09-23、下の終了側の直しをそのまま開始側にも使って発覚）。
  const hasValue = (r: Row) => shown.some((key) => r[key] !== null);
  const firstIndex = rows.findIndex(hasValue);
  const lastShownIndex = rows.length - 1 - [...rows].reverse().findIndex(hasValue);
  // 終了側だけ、shown が止まっていても available（どれか1本にでも値がある）
  // 日までは続けて含める。販売中の出品が一時的に3件を切ると、主役の
  // 「販売中の平均」だけが直近の日だけ null になる（3件未満は出さない仕様）。
  // shown だけで判定すると、その系列が null の直近の日がまるごと右端から
  // 切り捨てられ、実際はデータがある日なのに「グラフが止まった」ように
  // 見えていた（1弾パラレル竈門炭治郎 A01-002、2026-09-23）。
  const hasAnyValue = (r: Row) => available.some((key) => r[key] !== null);
  let lastIndex = lastShownIndex;
  for (let i = lastShownIndex + 1; i < rows.length; i++) {
    if (hasAnyValue(rows[i])) lastIndex = i;
  }
  const plotted = firstIndex < 0 ? rows : rows.slice(firstIndex, lastIndex + 1);
  // 90日・180日・365日のように点が多い期間は、丸を並べると線がつぶれて
  // 見えなくなる（ユーザー指摘「90日分貯まったら...みにくい」）。
  // 幅が広いグラフ（narrowでない）でも、点の数で丸を消す
  const manyPoints = plotted.length > 40;
  const values = shown.flatMap((key) =>
    rows.map((r) => r[key]).filter((v): v is number => v !== null),
  );
  const scale = niceScale(values);

  function toggle(key: SeriesKey) {
    setOff((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      // 全部消すと何も見えなくなるので、最後の1本は残す
      if (available.every((k) => next[k])) return prev;
      return next;
    });
  }

  return (
    <div>
      <div className="chart-box">
        <ResponsiveContainer>
          <ComposedChart
            data={plotted}
            // 狭いときは余白を削って、線を引く場所をできるだけ広く取る
            margin={
              narrow
                ? { top: 6, right: 6, bottom: 0, left: 0 }
                : { top: 10, right: 16, bottom: 4, left: 4 }
            }
          >
            <defs>
              {shown.map((key) => (
                <linearGradient key={key} id={fillId(key)} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={colorOf[key]} stopOpacity={0.22} />
                  <stop offset="100%" stopColor={colorOf[key]} stopOpacity={0} />
                </linearGradient>
              ))}
            </defs>
            <CartesianGrid stroke="var(--border)" vertical={false} />
            <XAxis
              dataKey="label"
              tick={{ fontSize: narrow ? 9 : 11, fill: "var(--text-dim)" }}
              stroke="var(--border)"
              tickLine={false}
              // 日付が重なると読めないので、狭いときは間引く
              minTickGap={narrow ? 30 : 16}
            />
            <YAxis
              domain={scale ? scale.domain : ["auto", "auto"]}
              ticks={scale?.ticks}
              tick={{ fontSize: narrow ? 9 : 11, fill: "var(--text-dim)" }}
              stroke="var(--border)"
              tickLine={false}
              // 76pxのままだと、半分の幅のタイルでは軸だけで半分を使ってしまう
              width={narrow ? 34 : 76}
              tickFormatter={(v: number) =>
                narrow ? shortYen(v) : `${v.toLocaleString("ja-JP")}円`
              }
            />
            {/* 金額の吹き出しは、線の出し分けを出す大きいグラフだけ。
                ホームやランキングの小さいタイルでは、カードに触れただけで
                金額が浮き出て邪魔になる */}
            {showLegend ? (
            <Tooltip
              contentStyle={{
                background: "var(--surface)",
                border: "1px solid var(--border-strong)",
                borderRadius: 6,
                fontSize: 12,
                color: "var(--text)",
                boxShadow: "var(--shadow-sm)",
              }}
              labelStyle={{ color: "var(--text-dim)", marginBottom: 2 }}
              formatter={(value: number | string, name: string) => [
                typeof value === "number" ? `${value.toLocaleString("ja-JP")}円` : value,
                name,
              ]}
            />
            ) : null}
            {shown.map((key) => (
              <Area
                key={key}
                name={LABELS[key]}
                type="linear"
                dataKey={key}
                stroke={colorOf[key]}
                strokeWidth={narrow ? 2 : 2.5}
                // 主役の線はレアリティで色が変わるので、
                // 補助の線は色ではなく破線で区別する（灰色同士でも紛れないように）
                // 破線は「主役ではない線」を見分けるための印なので、
                // 線が1本しかないときは実線にする。1本きりの破線は
                // 「仮の数字」「まだ出来ていない」ように見えてしまう
                // （サポートカードは販売中の出品が少なく、取引の平均しか
                // 引けないカードが多いので、そこが全部そう見えていた）。
                strokeDasharray={shown.length === 1 || key === PRIMARY ? undefined : "5 4"}
                fill={`url(#${fillId(key)})`}
                dot={
                  // 狭い枠に30日ぶんの丸を並べると、線が丸で埋まって形が見えない。
                  // 広い枠でも、90日・180日・365日のように点数が多いと同じことが
                  // 起きるので、点の数でも消す。1日しか無いときだけは、
                  // 点を出さないと何も描かれない。
                  !singlePoint && (narrow || manyPoints)
                    ? false
                    : {
                        r: singlePoint ? 5 : 3.5,
                        fill: "var(--surface)",
                        stroke: colorOf[key],
                        strokeWidth: 2,
                      }
                }
                activeDot={{ r: 6, fill: colorOf[key], strokeWidth: 0 }}
                connectNulls
                isAnimationActive={false}
              />
            ))}
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      {/* 凡例を出さない小さいグラフでは、何の線なのかを一言だけ添える。
          販売中の出品が少ないカードは「取引の平均」で線を引いているのに、
          見た目からはそれが分からなかった。 */}
      {!showLegend && shown.length >= 1 ? (
        <div className="chart-caption">{shown.map((key) => LABELS[key]).join(" / ")}</div>
      ) : null}

      {showLegend && available.length > 1 ? (
        <div className="chart-legend">
          {available.map((key) => (
            <button
              key={key}
              type="button"
              className={shown.includes(key) ? "" : "muted"}
              onClick={() => toggle(key)}
            >
              <span
                className="legend-mark"
                style={{ background: shown.includes(key) ? colorOf[key] : "var(--text-faint)" }}
              />
              {LABELS[key]}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
