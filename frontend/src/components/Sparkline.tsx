/**
 * タイルに添える小さな折れ線。
 *
 * 目盛りも数字も出さない。上がっているか下がっているかの形だけ見せる。
 * グラフ用のライブラリは詳細ページで既に読み込んでいるが、ホームでは
 * 20個以上並ぶので、SVGを直接書いて軽くしている。
 */
export function Sparkline({
  values,
  width = 146,
  height = 30,
}: {
  values: number[];
  width?: number;
  height?: number;
}) {
  if (values.length < 2) return null;

  const min = Math.min(...values);
  const max = Math.max(...values);
  const flat = max === min;
  const pad = 3;
  const innerH = height - pad * 2;

  const points = values.map((v, i) => {
    const x = (i / (values.length - 1)) * width;
    // 全部同じ値のときは高さで割れないので、真ん中に水平線を引く
    const y = flat ? height / 2 : pad + (1 - (v - min) / (max - min)) * innerH;
    return [x, y] as const;
  });

  const line = points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  // 線の下を薄く塗る。折れ線だけだと細くて目に入らない
  const area = `${line} ${width},${height} 0,${height}`;

  const rising = values[values.length - 1] >= values[0];
  const color = rising ? "var(--up)" : "var(--down)";
  const id = `spark-${rising ? "up" : "down"}`;

  return (
    <svg
      className="spark"
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity="0.22" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={area} fill={`url(#${id})`} />
      <polyline
        points={line}
        fill="none"
        stroke={color}
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
