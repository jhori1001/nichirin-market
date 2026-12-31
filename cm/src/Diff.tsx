import React from "react";
import { AbsoluteFill, Audio, Img, Sequence, interpolate, staticFile, useCurrentFrame } from "remotion";
import diff from "./diff.json";
import tl from "./diff-timeline.json";
import { Background, Card, Chip, DIM, GOLD, RED, RED_HOT, TEXT, TITLE, WHITE, chips, ease, usePop, yen } from "./Ranking";

/*
 * 「前回のTOP10、N日でどう動いた？」（縦型 1080×1920、30fps）。2026-11-17〜。
 *
 * データは tools/make_diff_data.py が公開サイトから作った src/diff.json（Actions も DB も使わない）。
 * 台本と場面の長さは tools/make_diff_narration.py が src/diff-timeline.json に書く。
 *
 * 見せ方（ユーザー指定「続きが気になる・焦らしすぎない」）:
 *   hook  2秒で問いかけ → chart ですぐ答え（順位の入れ替わりを線で）→ up / down / top で中身
 *   → end で「全カードのグラフはプロフィールのリンクから」。1位も途中で隠さない
 */

type Item = (typeof diff.items)[number];
const FPS = tl.fps;
const BLUE = "#7cb8ff";
const byKey = (k: string | null) => diff.items.find((x) => x.key === k) as Item | undefined;
const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
const baseName = (n: string) => n.split("（")[0];
const tag = (it: Item) => (it.rarity === "PR" ? "プロモ" : (it.series ?? ""));
const sign = (n: number) => (n > 0 ? "+" : n < 0 ? "−" : "±");

// ---------------------------------------------------------------- 共通

const Top: React.FC<{ kicker: string; title: React.ReactNode }> = ({ kicker, title }) => {
  const a = usePop(0, 14);
  return (
    <div style={{ position: "absolute", top: 150, left: 0, right: 0, textAlign: "center", transform: `translateY(${(1 - a) * -30}px)`, opacity: a }}>
      <div style={{ fontFamily: TEXT, fontWeight: 900, fontSize: 38, color: GOLD, letterSpacing: "0.1em" }}>{kicker}</div>
      <div style={{ fontFamily: TITLE, fontSize: 76, color: WHITE, lineHeight: 1.15, marginTop: 6 }}>{title}</div>
    </div>
  );
};

/** 値動きの折れ線。前回の日と今日に印。frame `at` から伸びる */
const Graph: React.FC<{ it: Item; at: number; color: string; width?: number; height?: number }> = ({ it, at, color, width = 880, height = 330 }) => {
  const frame = useCurrentFrame();
  const pts = it.graph;
  if (pts.length < 2) return null;
  const ps = pts.map((p) => p.price);
  const lo = Math.min(...ps), hi = Math.max(...ps);
  const pad = (hi - lo) * 0.25 || hi * 0.05;
  const L = 40, R = width - 40, T = 50, B = height - 60;
  const X = (i: number) => L + (i / (pts.length - 1)) * (R - L);
  const Y = (v: number) => B - ((v - (lo - pad)) / (hi + pad - (lo - pad))) * (B - T);
  const d = pts.map((p, i) => `${i ? "L" : "M"}${X(i).toFixed(1)} ${Y(p.price).toFixed(1)}`).join(" ");
  const prog = ease((frame - at) / 30);
  const iPrev = pts.findIndex((p) => p.date === diff.prev_date);
  const iNow = pts.length - 1;
  // 前回と今日は数日しか離れていないので、ラベルは「今日=点の上・右寄せ」「前回=点の下・右寄せ」に分けて重ねない
  // 2つの点のうち、高いほうはラベルを点の上に、低いほうは下に出す（数日しか離れていないので重ならないように）
  const higher = (i: number) => {
    const other = i === iNow ? iPrev : iNow;
    return other < 0 || pts[i].price >= pts[other].price;
  };
  // 文字が線と重ならない高さを選ぶ（2026-12-31〜。文字の幅のあいだで線がいちばん高い所の上か、いちばん低い所の下。近いほう）。
  // 2つのラベルが横に重なるほど日が近いときだけ、上の「高いほうは上」に従う
  const labelY = (i: number, strong: boolean) => {
    const y = Y(pts[i].price);
    const near = iPrev >= 0 && X(iPrev) > R - 310;
    if (near) return y + (higher(i) ? -28 : 50);
    const x1 = X(i) + (strong ? 10 : -18), x0 = x1 - (strong ? 310 : 235);
    const ys = [y];
    for (let x = Math.max(L, x0); x <= Math.min(R, x1); x += 4) {
      const t = ((x - L) / (R - L)) * iNow, k = Math.min(iNow - 1, Math.floor(t));
      ys.push(Y(pts[k].price + (pts[k + 1].price - pts[k].price) * (t - k)));
    }
    const up = Math.min(...ys) - 24, down = Math.max(...ys) + (strong ? 54 : 44);
    return down <= B - 8 && down - y <= y - up ? down : up;
  };
  const mark = (i: number, strong: boolean) =>
    i < 0 ? null : (
      <g opacity={interpolate(prog, [i / iNow - 0.05, i / iNow], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })}>
        <circle cx={X(i)} cy={Y(pts[i].price)} r={strong ? 14 : 11} fill={strong ? color : WHITE} stroke="#0d0a0b" strokeWidth={4} />
        <text
          x={X(i) + (strong ? 10 : -18)}
          y={labelY(i, strong)}
          textAnchor="end"
          fontFamily={TITLE}
          fontSize={strong ? 42 : 32}
          fill={strong ? color : DIM}
        >
          {strong ? "今日 " : "前回 "}
          {yen(pts[i].price)}
        </text>
      </g>
    );
  return (
    <svg width={width} height={height} style={{ overflow: "visible" }}>
      <line x1={L} x2={R} y1={B} y2={B} stroke="rgba(255,248,242,0.25)" strokeWidth={2} />
      {iPrev >= 0 ? <rect x={X(iPrev)} y={T - 20} width={X(iNow) - X(iPrev)} height={B - T + 20} fill={color} opacity={0.12 * prog} /> : null}
      <path d={d} fill="none" stroke={color} strokeWidth={8} strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - prog} style={{ filter: `drop-shadow(0 0 12px ${color})` }} />
      {mark(iPrev, false)}
      {mark(iNow, true)}
      <text x={L} y={B + 44} fontFamily={TEXT} fontWeight={900} fontSize={28} fill={DIM}>
        {md(pts[0].date)}
      </text>
      <text x={R} y={B + 44} textAnchor="end" fontFamily={TEXT} fontWeight={900} fontSize={28} fill={WHITE}>
        {md(diff.date)}
      </text>
      <text x={(L + R) / 2} y={B + 44} textAnchor="middle" fontFamily={TEXT} fontWeight={700} fontSize={24} fill={DIM}>
        販売中の平均・{pts.length}日分
      </text>
    </svg>
  );
};

/** 増減の大きな数字（駆け上がる） */
const Change: React.FC<{ it: Item; at: number; color: string }> = ({ it, at, color }) => {
  const frame = useCurrentFrame();
  const v = (it.change ?? 0) * ease((frame - at) / 18);
  const pop = usePop(at, 10);
  return (
    <div style={{ textAlign: "center", transform: `scale(${0.6 + 0.4 * pop})` }}>
      <div style={{ fontFamily: TITLE, fontSize: 150, lineHeight: 1, color, textShadow: `0 8px 0 rgba(0,0,0,0.5), 0 0 40px ${color}` }}>
        {sign(it.change ?? 0)}
        {Math.abs(Math.round(v)).toLocaleString("ja-JP")}円
      </div>
      <div style={{ fontFamily: TEXT, fontWeight: 900, fontSize: 44, color: WHITE, marginTop: 14 }}>
        {yen(it.from ?? 0)} → {yen(it.to ?? 0)}（{sign(it.change_ratio ?? 0)}
        {Math.abs(it.change_ratio ?? 0)}%）
      </div>
    </div>
  );
};

const NameRow: React.FC<{ it: Item; at?: number }> = ({ it, at = 0 }) => {
  const a = usePop(at, 13);
  return (
    <div style={{ textAlign: "center", opacity: a }}>
      <div style={{ fontFamily: TITLE, fontSize: 70, color: WHITE, lineHeight: 1.1 }}>{baseName(it.name)}</div>
      <div style={{ display: "flex", gap: 14, justifyContent: "center", marginTop: 16, flexWrap: "wrap", padding: "0 80px" }}>
        {chips(it as never).slice(0, 4).map((c) => (
          <Chip key={c.label} label={c.label} kind={c.style} />
        ))}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------- 場面

const Hook: React.FC = () => {
  const frame = useCurrentFrame();
  const a = usePop(0, 10);
  const b = usePop(10, 10);
  const c = usePop(20, 12);
  // 冒頭にカードを3枚（2026-12-06、ユーザー指示「冒頭はカードを載せたい、3枚ぐらい」）。
  // 上がった・1位・下がった（無ければ2位）を扇形に。真ん中が1位
  const fan = usePop(14, 13);
  const third = byKey(tl.down) ?? diff.items.find((x) => x.key !== tl.top && x.key !== tl.up);
  const fanCards = [byKey(tl.up), byKey(tl.top), third].filter((x, i, arr): x is Item => !!x && arr.findIndex((y) => y?.key === x.key) === i);
  return (
    <AbsoluteFill>
      <Background />
      <AbsoluteFill style={{ alignItems: "center", top: 1020 }}>
        <div style={{ position: "relative", width: 1000, height: 460 }}>
          {fanCards.map((it, i) => {
            const k = i - (fanCards.length - 1) / 2;
            const wide = it.card_type === "support";
            const center = it.key === tl.top;
            const w = (wide ? 330 : 240) * (center ? 1.15 : 1);
            return (
              <Img
                key={it.key}
                src={staticFile(`cards/${it.img}.webp`)}
                style={{
                  position: "absolute",
                  left: 500 - w / 2 + k * 250 * fan,
                  top: Math.abs(k) * 40 * fan + (wide ? 90 : 0),
                  width: w,
                  borderRadius: 12,
                  border: center ? `5px solid ${GOLD}` : "3px solid rgba(255,255,255,0.7)",
                  boxShadow: center ? `0 0 40px ${GOLD}, 0 24px 50px rgba(0,0,0,0.6)` : "0 24px 50px rgba(0,0,0,0.6)",
                  transform: `rotate(${k * 9 * fan}deg) translateY(${(1 - fan) * 800}px)`,
                  zIndex: center ? 5 : 1,
                }}
              />
            );
          })}
        </div>
      </AbsoluteFill>
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "flex-start", paddingTop: 250, flexDirection: "column", gap: 28 }}>
        <div style={{ fontFamily: TEXT, fontWeight: 900, fontSize: 46, color: GOLD, letterSpacing: "0.12em", opacity: a }}>日輪バトルスラッシュ 高額TOP10</div>
        <div style={{ fontFamily: TITLE, fontSize: 120, color: WHITE, lineHeight: 1.15, textAlign: "center", transform: `scale(${a})` }}>
          前回から
          <br />
          <span style={{ color: RED_HOT }}>{tl.days}日</span>で
        </div>
        <div style={{ fontFamily: TITLE, fontSize: 132, color: GOLD, transform: `scale(${b}) rotate(${-3 + Math.sin(frame / 5) * 1.2}deg)`, textShadow: "0 8px 0 #6b1620" }}>どう動いた？</div>
        <div
          style={{
            opacity: c,
            fontFamily: TEXT,
            fontWeight: 900,
            fontSize: 44,
            color: WHITE,
            border: `3px solid ${GOLD}`,
            borderRadius: 999,
            padding: "14px 44px",
            marginTop: 20,
          }}
        >
          {md(diff.prev_date)} → {md(diff.date)}
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

/** 前回と今日の順位を線で結ぶ（入れ替わりがひと目で分かる） */
const Chart: React.FC = () => {
  const frame = useCurrentFrame();
  const up = tl.up;
  const xL = 190, xR = 560, y0 = 430, step = 110;
  const Y = (r: number) => y0 + (r - 1) * step;
  const prog = ease((frame - 18) / 40);
  return (
    <AbsoluteFill>
      <Background glow="rgba(214,59,74,0.25)" />
      <Top kicker={`前回 ${md(diff.prev_date)} → 今日 ${md(diff.date)}`} title={<>TOP10 <span style={{ color: RED_HOT }}>順位の動き</span></>} />
      <svg width={1080} height={1920} style={{ position: "absolute", inset: 0 }}>
        <text x={xL} y={y0 - 64} textAnchor="middle" fontFamily={TEXT} fontWeight={900} fontSize={32} fill={DIM}>前回</text>
        <text x={xR} y={y0 - 64} textAnchor="middle" fontFamily={TEXT} fontWeight={900} fontSize={32} fill={WHITE}>今日</text>
        {diff.items.map((it) => {
          if (!it.prev_rank) return null;
          const moved = it.prev_rank !== it.rank;
          const hot = it.key === up;
          const color = !moved ? "rgba(255,248,242,0.28)" : it.rank < it.prev_rank ? RED_HOT : BLUE;
          return (
            <path
              key={it.key}
              d={`M${xL} ${Y(it.prev_rank)} C${(xL + xR) / 2} ${Y(it.prev_rank)} ${(xL + xR) / 2} ${Y(it.rank)} ${xR} ${Y(it.rank)}`}
              fill="none"
              stroke={color}
              strokeWidth={hot ? 14 : moved ? 8 : 4}
              strokeLinecap="round"
              pathLength={1}
              strokeDasharray={1}
              strokeDashoffset={1 - prog}
              style={hot ? { filter: `drop-shadow(0 0 16px ${RED_HOT})` } : undefined}
            />
          );
        })}
        {Array.from({ length: 10 }, (_, i) => (
          <g key={i}>
            <circle cx={xL} cy={Y(i + 1)} r={30} fill="#1d1517" stroke="rgba(255,248,242,0.4)" strokeWidth={3} />
            <text x={xL} y={Y(i + 1) + 12} textAnchor="middle" fontFamily={TITLE} fontSize={34} fill={DIM}>{i + 1}</text>
          </g>
        ))}
      </svg>
      {diff.items.map((it, i) => {
        const hot = it.key === up;
        const a = interpolate(frame, [30 + i * 3, 42 + i * 3], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
        const moved = it.prev_rank !== null && it.prev_rank !== it.rank;
        // 前回のTOP10にいなかったカードは「TOP10入り！」（2026-12-16、「→ 変わらず」と出ていた）
        const arrow = it.prev_rank === null ? "▲ TOP10入り！" : !moved ? "" : it.rank < it.prev_rank ? `▲${it.prev_rank - it.rank}` : `▼${it.rank - it.prev_rank}`;
        return (
          <div
            key={it.key}
            style={{
              position: "absolute",
              left: xR - 34,
              top: Y(it.rank) - 46,
              height: 92,
              width: 1080 - xR - 50,
              display: "flex",
              alignItems: "center",
              gap: 18,
              opacity: a,
              background: hot ? "rgba(255,68,88,0.22)" : "transparent",
              borderRadius: 18,
              paddingLeft: 0,
            }}
          >
            <div style={{ fontFamily: TITLE, fontSize: 46, width: 68, textAlign: "center", color: it.rank <= 3 ? GOLD : WHITE }}>{it.rank}</div>
            <Img src={staticFile(`cards/${it.img}.webp`)} style={{ height: 84, borderRadius: 6, boxShadow: "0 4px 12px rgba(0,0,0,0.6)" }} />
            <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              <div style={{ fontFamily: TEXT, fontWeight: 900, fontSize: 36, color: WHITE, lineHeight: 1.1, whiteSpace: "nowrap" }}>
                {baseName(it.name)}
                <span style={{ fontSize: 24, color: DIM, marginLeft: 10 }}>{tag(it)}</span>
              </div>
              <div style={{ fontFamily: TEXT, fontWeight: 900, fontSize: 28, color: arrow.startsWith("▲") ? RED_HOT : arrow ? BLUE : DIM, lineHeight: 1.1 }}>
                {arrow || "→ 変わらず"}
              </div>
            </div>
          </div>
        );
      })}
    </AbsoluteFill>
  );
};

const Spot: React.FC<{ it: Item; kind: "up" | "down" }> = ({ it, kind }) => {
  const color = kind === "up" ? RED_HOT : BLUE;
  const pop = usePop(0, 12);
  return (
    <AbsoluteFill>
      <Background glow={kind === "up" ? "rgba(214,59,74,0.5)" : "rgba(80,130,220,0.35)"} />
      <Top
        kicker={kind === "up" ? "いちばん上がった" : "順位ダウン"}
        title={
          kind === "up" ? (
            <>
              <span style={{ color: RED_HOT }}>▲</span> {it.prev_rank ? `${it.prev_rank}位` : "圏外"} → {it.rank}位
            </>
          ) : (
            <>
              <span style={{ color: BLUE }}>▼</span> {it.prev_rank}位 → {it.rank}位
            </>
          )
        }
      />
      <div style={{ position: "absolute", top: 370, left: 0, right: 0, display: "flex", justifyContent: "center", alignItems: "flex-start", gap: 40, transform: `scale(${0.85 + 0.15 * pop})` }}>
        <Card it={it as never} width={300} shine={kind === "up"} />
        <div style={{ width: 520, paddingTop: 30 }}>
          <div style={{ fontFamily: TITLE, fontSize: 66, color: WHITE, lineHeight: 1.1 }}>{baseName(it.name)}</div>
          <div style={{ display: "flex", gap: 12, marginTop: 18, flexWrap: "wrap" }}>
            {chips(it as never).slice(0, 4).map((c) => (
              <Chip key={c.label} label={c.label} kind={c.style} />
            ))}
          </div>
        </div>
      </div>
      <div style={{ position: "absolute", top: 860, left: 100 }}>
        <Graph it={it} at={8} color={color} />
      </div>
      <div style={{ position: "absolute", top: 1250, left: 0, right: 0 }}>
        <Change it={it} at={30} color={color} />
      </div>
    </AbsoluteFill>
  );
};

const TopScene: React.FC<{ it: Item }> = ({ it }) => {
  const frame = useCurrentFrame();
  const pop = usePop(0, 10);
  const keep = it.prev_rank === 1;
  return (
    <AbsoluteFill>
      <Background glow="rgba(240,201,107,0.4)" />
      <Top kicker="そして1位は" title={<span style={{ color: GOLD }}>{keep ? "1位キープ！" : "新1位！"}</span>} />
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "flex-start", paddingTop: 390, flexDirection: "column", gap: 34 }}>
        <div style={{ transform: `scale(${0.7 + 0.3 * pop}) rotate(${Math.sin(frame / 12) * 1.2}deg)` }}>
          <Card it={it as never} width={460} />
        </div>
        <NameRow it={it} at={6} />
        <div style={{ fontFamily: TITLE, fontSize: 110, color: GOLD, lineHeight: 1, textShadow: "0 6px 0 #6b1620, 0 0 30px rgba(240,201,107,0.45)", opacity: pop }}>
          {yen(it.price)}
        </div>
        {it.change !== null ? (
          <div style={{ fontFamily: TEXT, fontWeight: 900, fontSize: 40, color: DIM, opacity: pop }}>
            前回比 {sign(it.change)}
            {Math.abs(it.change).toLocaleString("ja-JP")}円
          </div>
        ) : null}
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

const End: React.FC = () => {
  const frame = useCurrentFrame();
  const a = usePop(0, 11);
  const b = usePop(8, 12);
  const glow = 0.6 + 0.4 * Math.abs(Math.sin(frame / 8));
  const rest = diff.items.slice(3, 10);
  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ background: "#f7f5f2" }} />
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "flex-start", flexDirection: "column", paddingTop: 230, gap: 40 }}>
        <div style={{ fontFamily: TITLE, fontSize: 66, color: "#1c1d22", textAlign: "center", lineHeight: 1.3, transform: `scale(${a})` }}>
          4位〜10位と<span style={{ color: RED }}>全カード</span>の
          <br />
          値動きグラフは
        </div>
        <div style={{ display: "flex", gap: 10, transform: `scale(${b})` }}>
          {rest.map((it) => (
            <Img key={it.key} src={staticFile(`cards/${it.img}.webp`)} style={{ width: 118, borderRadius: 8, boxShadow: "0 8px 18px rgba(0,0,0,0.25)" }} />
          ))}
        </div>
        <div
          style={{
            transform: `scale(${b})`,
            fontFamily: TEXT,
            fontWeight: 900,
            fontSize: 62,
            color: "#fff",
            background: `linear-gradient(90deg, ${RED}, #b32a38)`,
            padding: "26px 60px",
            borderRadius: 999,
            boxShadow: `0 0 ${40 * glow}px rgba(214,59,74,${0.6 * glow})`,
            textAlign: "center",
          }}
        >
          プロフィールのリンクから
        </div>
        <div style={{ fontFamily: TITLE, fontSize: 56, color: "#1c1d22", transform: `scale(${b})` }}>kadosoba.com</div>
        <div style={{ fontFamily: TEXT, fontWeight: 900, fontSize: 44, color: "#1c1d22", opacity: b }}>次の動きもお見逃しなく</div>
        <div style={{ fontFamily: TEXT, fontWeight: 700, fontSize: 24, color: "#6b6670", textAlign: "center", lineHeight: 1.7, marginTop: 4 }}>
          ※ 順位と金額はサイトのランキング（{md(diff.date)}時点）。値動きはフリマで販売中の出品の平均
          <br />
          （出品3件以上の日）を前回 {md(diff.prev_date)} と比べた参考値です
          <br />
          非公式のファンサイトです　VOICEVOX:春日部つむぎ
          <br />
          ©吾峠呼世晴／集英社・アニプレックス・ufotable　©Konami Arcade Games
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------- 全体

export const RankingDiff: React.FC = () => {
  const up = byKey(tl.up)!;
  const down = byKey(tl.down);
  const top = byKey(tl.top)!;
  const body: Record<string, React.ReactNode> = {
    hook: <Hook />,
    chart: <Chart />,
    up: <Spot it={up} kind="up" />,
    down: down ? <Spot it={down} kind="down" /> : null,
    top: <TopScene it={top} />,
    end: <End />,
  };
  return (
    <AbsoluteFill style={{ background: "#0d0a0b" }}>
      {/* BGM はユーザー指定の曲（2026-12-09）。短ければくり返し、最後の1秒で消す */}
      <Audio
        src={staticFile("audio/bgm-kimetsu.mp3")}
        loop
        volume={(f) => 0.2 * Math.min(1, Math.max(0, (Math.round(tl.total * FPS) - f) / 30))}
      />
      {tl.scenes.map((s) => (
        <Sequence key={s.key} from={Math.round(s.start * FPS)} durationInFrames={Math.round(s.dur * FPS)}>
          {body[s.key]}
          <Sequence from={4}>
            <Audio src={staticFile(`audio/diff-${s.key}.wav`)} volume={1} />
          </Sequence>
        </Sequence>
      ))}
    </AbsoluteFill>
  );
};
