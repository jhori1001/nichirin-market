import { yen } from "@/lib/format";

/**
 * コラム記事の値動きのグラフ（2026-12-12〜、ユーザー「画像とか取り入れた方がいいよね」）。
 * 記事のファイルに固めた点から、書き出しのときに SVG で描く（画像ファイルも DB も使わない）。
 */
type Series = { label: string; points: [string, number][] };

const W = 360;
const H = 210;
const PAD = { l: 8, r: 8, t: 26, b: 26 };
const COLORS = ["var(--accent)", "var(--down)"];
const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;

export function PostChart({ title, series, caption }: { title: string; series: Series[]; caption?: string }) {
  const all = series.flatMap((s) => s.points);
  if (all.length < 2) return null;
  const days = all.map((p) => Date.parse(p[0]));
  const x0 = Math.min(...days);
  const x1 = Math.max(...days);
  const vals = all.map((p) => p[1]);
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const span = hi - lo || 1;
  const x = (d: string) => PAD.l + ((Date.parse(d) - x0) / (x1 - x0 || 1)) * (W - PAD.l - PAD.r);
  const y = (v: number) => PAD.t + (1 - (v - lo) / span) * (H - PAD.t - PAD.b);
  const main = series[0];
  const top = main.points.reduce((a, b) => (b[1] > a[1] ? b : a));
  const low = main.points.reduce((a, b) => (b[1] < a[1] ? b : a));
  const last = main.points[main.points.length - 1];
  const anchor = (px: number) => (px < 60 ? "start" : px > W - 60 ? "end" : "middle");
  const grid = [0, 0.5, 1].map((t) => PAD.t + t * (H - PAD.t - PAD.b));

  return (
    <figure className="post-chart">
      <p className="post-chart-title">📈 {title}</p>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title}のグラフ`}>
        <defs>
          <linearGradient id="pc-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#d63b4a" stopOpacity="0.28" />
            <stop offset="1" stopColor="#d63b4a" stopOpacity="0" />
          </linearGradient>
        </defs>
        {grid.map((g) => (
          <line key={g} x1={PAD.l} x2={W - PAD.r} y1={g} y2={g} className="post-chart-grid" />
        ))}
        <path
          d={`M${x(main.points[0][0])},${H - PAD.b} ${main.points.map((p) => `L${x(p[0])},${y(p[1])}`).join(" ")} L${x(last[0])},${H - PAD.b} Z`}
          fill="url(#pc-fill)"
        />
        {series.map((s, i) => (
          <polyline
            key={s.label}
            points={s.points.map((p) => `${x(p[0])},${y(p[1])}`).join(" ")}
            fill="none"
            stroke={COLORS[i] ?? "var(--text-dim)"}
            strokeWidth={i === 0 ? 2.6 : 2}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        ))}
        {/* いちばん高い点・安い点・いまの点 */}
        <circle cx={x(top[0])} cy={y(top[1])} r="4" className="post-chart-dot is-top" />
        <text x={x(top[0])} y={y(top[1]) - 8} textAnchor={anchor(x(top[0]))} className="post-chart-label is-top">
          最高 {yen(top[1])}（{md(top[0])}）
        </text>
        {low[0] !== top[0] ? (
          <>
            <circle cx={x(low[0])} cy={y(low[1])} r="3.5" className="post-chart-dot is-low" />
            <text x={x(low[0]) + (anchor(x(low[0])) === "end" ? -8 : 8)} y={y(low[1]) - 8} textAnchor={anchor(x(low[0])) === "end" ? "end" : "start"} className="post-chart-label is-low">
              最安 {yen(low[1])}
            </text>
          </>
        ) : null}
        <circle cx={x(last[0])} cy={y(last[1])} r="4.5" className="post-chart-dot is-now" />
        <text x={PAD.l} y={H - 6} className="post-chart-axis">{md(main.points[0][0])}</text>
        <text x={W - PAD.r} y={H - 6} textAnchor="end" className="post-chart-axis">{md(last[0])}</text>
      </svg>
      <div className="post-chart-legend">
        {series.map((s, i) => (
          <span key={s.label}>
            <i style={{ background: COLORS[i] }} />
            {s.label}
          </span>
        ))}
        <span className="post-chart-now">いま {yen(last[1])}</span>
      </div>
      {caption ? <figcaption>{caption}</figcaption> : null}
    </figure>
  );
}
