import React from "react";
import {
  AbsoluteFill,
  Audio,
  Img,
  Sequence,
  continueRender,
  delayRender,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import data from "./data.json";
import timeline from "./timeline.json";

/*
 * 日輪バトルスラッシュ 高額カード TOP10（縦型 1080×1920、30fps）。
 *
 * 順位・金額・カードの絵は公開サイトの /api/x-ranking?n=10（サイトのランキングと同じ計算）を
 * そのまま保存した src/data.json と public/cards/ から読む（どちらもリポジトリには入れない）。
 * 場面の長さはナレーションの長さから tools/make_narration.py が決めて src/timeline.json に書く。
 *
 * Instagram のリールは、下（説明文）と右（いいね等）がアプリの表示で隠れるので、
 * 大事なものは上 150〜下 1560px、左右は 80〜960px に置く。
 */

type Item = (typeof data.items)[number];
type Scene = (typeof timeline.scenes)[number];

// ---------------------------------------------------------------- 色・文字

const BG = "#0d0a0b";
const RED = "#d63b4a";
const RED_HOT = "#ff4458";
const GOLD = "#f0c96b";
const GOLD_DEEP = "#c8962e";
const WHITE = "#fff8f2";
const DIM = "#bfb3ad";

const TITLE = "Dela"; // Dela Gothic One（OFL）。数字・見出し
const TEXT = "ZenKaku"; // Zen Kaku Gothic New（OFL）。名前・説明

if (typeof document !== "undefined") {
  const handle = delayRender("font");
  const faces = [
    new FontFace(TITLE, `url(${staticFile("fonts/DelaGothicOne-Regular.ttf")})`, { weight: "400" }),
    new FontFace(TEXT, `url(${staticFile("fonts/ZenKakuGothicNew-Bold.ttf")})`, { weight: "700" }),
    new FontFace(TEXT, `url(${staticFile("fonts/ZenKakuGothicNew-Black.ttf")})`, { weight: "900" }),
  ];
  Promise.all(faces.map((f) => f.load()))
    .then((loaded) => {
      loaded.forEach((f) => document.fonts.add(f));
      continueRender(handle);
    })
    .catch(() => continueRender(handle));
}

const FPS = timeline.fps;

// 弾ごとのランキング（2026-12-01〜、例「3弾 高額カード TOP10（速報）」）。
// tools/make_ranking_data.py --series 3弾 で data.json に label が入る。無ければ全体のランキング
const LABEL: string = (data as { label?: string }).label ?? "";
const N = data.items.length;
const TOPN = `TOP${N}`;
const yen = (n: number) => `${Math.round(n).toLocaleString("ja-JP")}円`;
const baseName = (name: string) => name.split("（")[0];
const imageFile = (it: Item) => `cards/${(it.image ?? "").split("/")[3]}.webp`;

/** 番号の印字が無いプロモ（cards.card_id が空）の、カード裏の番号 */
const PROMO_NUMBER: Record<string, string> = {
  "冨岡義勇（プロモ）": "P02-003",
  "冨岡義勇（配布プロモ）": "P01-004",
};

function chips(it: Item): { label: string; style: "gold" | "rainbow" | "red" | "plain" }[] {
  const out: { label: string; style: "gold" | "rainbow" | "red" | "plain" }[] = [];
  if (it.rarity) out.push({ label: it.rarity, style: it.rarity === "PR" ? "red" : "gold" });
  if (it.is_parallel) out.push({ label: "パラレル", style: "rainbow" });
  if (it.rarity === "PR") out.push({ label: it.name.includes("キャンペーン") || PROMO_NUMBER[it.name] === "P02-003" ? "キャンペーン" : "プロモ", style: "plain" });
  if (it.series) out.push({ label: it.series, style: "plain" });
  const number = it.card_id ?? PROMO_NUMBER[it.name];
  if (number) out.push({ label: number, style: "plain" });
  return out;
}

const ease = (x: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);

function usePop(delay = 0, damping = 12, mass = 0.7) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return spring({ frame: frame - delay, fps, config: { damping, mass } });
}

// ---------------------------------------------------------------- 背景

/** 麻の葉（六角の星形の連なり）を薄く敷いた和柄 */
const Asanoha: React.FC<{ opacity?: number }> = ({ opacity = 0.08 }) => {
  const frame = useCurrentFrame();
  const s = 120;
  const h = s * Math.sqrt(3);
  return (
    <svg width="1080" height="1920" style={{ position: "absolute", inset: 0, opacity }}>
      <defs>
        <pattern id="asa" width={s} height={h} patternUnits="userSpaceOnUse" patternTransform={`translate(${(frame * 0.4) % s} ${(frame * 0.25) % h})`}>
          {[
            [0, 0],
            [s, 0],
            [0, h],
            [s, h],
            [s / 2, h / 2],
          ].map(([cx, cy], i) =>
            [0, 60, 120, 180, 240, 300].map((deg) => {
              const r = (deg * Math.PI) / 180;
              return (
                <line
                  key={`${i}-${deg}`}
                  x1={cx}
                  y1={cy}
                  x2={cx + Math.cos(r) * (s / 2)}
                  y2={cy + Math.sin(r) * (s / 2)}
                  stroke={GOLD}
                  strokeWidth={2}
                />
              );
            }),
          )}
          <path d={`M0 0 L${s / 2} ${h / 2} L${s} 0 M0 ${h} L${s / 2} ${h / 2} L${s} ${h}`} stroke={GOLD} strokeWidth={2} fill="none" />
        </pattern>
      </defs>
      <rect width="1080" height="1920" fill="url(#asa)" />
    </svg>
  );
};

/** 下から舞い上がる火の粉 */
const Embers: React.FC<{ count?: number; strength?: number }> = ({ count = 34, strength = 1 }) => {
  const frame = useCurrentFrame();
  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      {Array.from({ length: count }).map((_, i) => {
        const r = (k: number) => {
          const x = Math.sin((i + 1) * 12.9898 + k * 78.233) * 43758.5453;
          return x - Math.floor(x);
        };
        const speed = 2 + r(1) * 4;
        const y = 1960 - ((frame * speed + r(2) * 2000) % 2100);
        const x = r(3) * 1080 + Math.sin(frame / (18 + r(4) * 20) + i) * 30;
        const size = 4 + r(5) * 9;
        const o = (0.35 + 0.65 * Math.abs(Math.sin(frame / 9 + i))) * strength;
        return (
          <div
            key={i}
            style={{
              position: "absolute",
              left: x,
              top: y,
              width: size,
              height: size,
              borderRadius: 999,
              background: i % 3 === 0 ? GOLD : RED_HOT,
              boxShadow: `0 0 ${size * 2}px ${i % 3 === 0 ? GOLD : RED_HOT}`,
              opacity: o,
            }}
          />
        );
      })}
    </AbsoluteFill>
  );
};

const Background: React.FC<{ glow?: string }> = ({ glow = "rgba(214,59,74,0.45)" }) => (
  <AbsoluteFill style={{ background: BG }}>
    <AbsoluteFill style={{ background: `radial-gradient(ellipse 90% 55% at 50% 58%, ${glow} 0%, rgba(13,10,11,0) 70%)` }} />
    <Asanoha />
    <AbsoluteFill style={{ background: "linear-gradient(180deg, rgba(13,10,11,0.85) 0%, rgba(13,10,11,0) 22%, rgba(13,10,11,0) 75%, rgba(13,10,11,0.9) 100%)" }} />
    <Embers />
  </AbsoluteFill>
);

/** 上の見出し（順位の場面のあいだずっと出す） */
const Header: React.FC = () => (
  <div style={{ position: "absolute", top: 150, left: 0, right: 0, textAlign: "center" }}>
    <div style={{ fontFamily: TEXT, fontWeight: 900, fontSize: 40, color: GOLD, letterSpacing: "0.12em" }}>日輪バトルスラッシュ</div>
    <div style={{ fontFamily: TITLE, fontSize: 82, color: WHITE, lineHeight: 1.1, marginTop: 6 }}>
      {LABEL ? <span style={{ color: GOLD }}>{LABEL} </span> : null}高額カード <span style={{ color: RED_HOT }}>{TOPN}</span>
    </div>
  </div>
);

// ---------------------------------------------------------------- 部品

const Chip: React.FC<{ label: string; kind: "gold" | "rainbow" | "red" | "plain" }> = ({ label, kind }) => {
  const bg =
    kind === "gold"
      ? `linear-gradient(135deg, ${GOLD} 0%, ${GOLD_DEEP} 100%)`
      : kind === "rainbow"
        ? "linear-gradient(90deg, #ff6b8b, #ffb35c, #ffe66b, #6bdc9b, #6bb6ff, #b48cff)"
        : kind === "red"
          ? RED
          : "rgba(255,248,242,0.12)";
  return (
    <div
      style={{
        fontFamily: TEXT,
        fontWeight: 900,
        fontSize: 38,
        lineHeight: 1,
        padding: "12px 24px",
        borderRadius: 999,
        background: bg,
        color: kind === "plain" ? WHITE : kind === "red" ? WHITE : "#2a1a08",
        border: kind === "plain" ? "2px solid rgba(255,248,242,0.35)" : "none",
        whiteSpace: "nowrap",
      }}
    >
      {label}
    </div>
  );
};

/** カードの絵。パラレルは光の帯が横切る */
const Card: React.FC<{ it: Item; width: number; enterAt?: number; shine?: boolean }> = ({ it, width, enterAt = 0, shine = true }) => {
  const frame = useCurrentFrame();
  const t = frame - enterAt;
  const sweep = interpolate(t, [14, 40], [-60, 160], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (
    <div style={{ position: "relative", width, borderRadius: width * 0.045, overflow: "hidden", boxShadow: `0 40px 90px rgba(0,0,0,0.7), 0 0 60px rgba(214,59,74,0.55), 0 0 0 4px ${GOLD}` }}>
      <Img src={staticFile(imageFile(it))} style={{ width: "100%", display: "block" }} />
      {shine ? (
        <div
          style={{
            position: "absolute",
            inset: 0,
            background: `linear-gradient(105deg, rgba(255,255,255,0) ${sweep - 18}%, rgba(255,255,255,0.55) ${sweep}%, rgba(255,255,255,0) ${sweep + 18}%)`,
            mixBlendMode: "screen",
          }}
        />
      ) : null}
    </div>
  );
};

const RankNumber: React.FC<{ rank: number; size?: number }> = ({ rank, size = 210 }) => {
  const top3 = rank <= 3;
  return (
    <div style={{ display: "flex", alignItems: "baseline", fontFamily: TITLE, lineHeight: 1 }}>
      <span style={{ fontSize: size * 0.32, color: top3 ? GOLD : WHITE, marginRight: 6 }}>第</span>
      <span
        style={{
          fontSize: size,
          backgroundImage: top3 ? `linear-gradient(180deg, #fff3c4 0%, ${GOLD} 45%, ${GOLD_DEEP} 100%)` : `linear-gradient(180deg, #ffffff 0%, #e6dcd6 100%)`,
          WebkitBackgroundClip: "text",
          color: "transparent",
          filter: `drop-shadow(0 6px 0 ${top3 ? "#6b4a10" : RED}) drop-shadow(0 0 24px ${top3 ? "rgba(240,201,107,0.6)" : "rgba(214,59,74,0.6)"})`,
        }}
      >
        {rank}
      </span>
      <span style={{ fontSize: size * 0.32, color: top3 ? GOLD : WHITE, marginLeft: 6 }}>位</span>
    </div>
  );
};

/** 金額。出てすぐ数字が駆け上がる */
/** 金額の出どころ。フリマの出品が3件に満たないカードはサイトと同じく店の値段（price_source "shop"） */
// 新しい弾の速報（make_ranking_data.py --series）は出品が少ないので、何件の平均かも出す
const priceLabel = (it: Item) => {
  const x = it as { price_source?: string; asking_count?: number };
  if (x.price_source === "shop") return "ショップ参考価格";
  return x.asking_count ? `フリマで販売中の平均（出品${x.asking_count}件）` : "フリマで販売中の平均";
};
const HAS_SHOP = data.items.some((it) => (it as { price_source?: string }).price_source === "shop");

const Price: React.FC<{ value: number; at: number; size?: number; label?: string }> = ({ value, at, size = 132, label = "フリマで販売中の平均" }) => {
  const frame = useCurrentFrame();
  const v = value * ease((frame - at) / 16);
  return (
    <div style={{ textAlign: "center" }}>
      <div
        style={{
          fontFamily: TITLE,
          fontSize: size,
          lineHeight: 1,
          color: GOLD,
          textShadow: `0 6px 0 #6b1620, 0 0 30px rgba(240,201,107,0.45)`,
          fontVariantNumeric: "tabular-nums",
        }}
      >
        {yen(v)}
      </div>
      <div style={{ fontFamily: TEXT, fontWeight: 700, fontSize: 30, color: DIM, marginTop: 14 }}>{label}</div>
    </div>
  );
};

// ---------------------------------------------------------------- 場面

const Intro: React.FC = () => {
  const frame = useCurrentFrame();
  const a = usePop(0, 10);
  const b = usePop(8, 11);
  const c = usePop(16, 12);
  const shake = frame < 20 ? Math.sin(frame * 2.3) * (20 - frame) * 0.6 : 0;
  // 3枚を扇に並べて、期待をあおる（1位はまだ見せない＝4〜6位。枚数が少ないときは2位以下の下から3枚）
  const fan = N >= 6 ? [data.items[3], data.items[4], data.items[5]] : data.items.slice(1).slice(-3);
  return (
    <AbsoluteFill>
      <Background glow="rgba(214,59,74,0.6)" />
      <div style={{ position: "absolute", top: 260, left: 0, right: 0, textAlign: "center", transform: `translateX(${shake}px)` }}>
        <div style={{ fontFamily: TEXT, fontWeight: 900, fontSize: 64, color: GOLD, letterSpacing: "0.1em", transform: `scale(${a})` }}>
          日輪バトルスラッシュ{LABEL ? ` ${LABEL}` : ""}
        </div>
        {LABEL ? (
          <div
            style={{
              display: "inline-block",
              marginTop: 18,
              fontFamily: TEXT,
              fontWeight: 900,
              fontSize: 56,
              color: "#fff",
              background: RED,
              padding: "8px 36px",
              borderRadius: 999,
              transform: `scale(${a}) rotate(-3deg)`,
              boxShadow: "0 0 30px rgba(255,68,88,0.6)",
            }}
          >
            稼働直後の速報
          </div>
        ) : null}
        <div style={{ fontFamily: TITLE, fontSize: 150, color: WHITE, lineHeight: 1.05, marginTop: 20, transform: `scale(${b})`, textShadow: `0 8px 0 ${RED}` }}>
          高額カード
        </div>
        <div
          style={{
            fontFamily: TITLE,
            fontSize: 230,
            lineHeight: 1,
            marginTop: 10,
            transform: `scale(${c}) rotate(-4deg)`,
            color: RED_HOT,
            textShadow: `0 10px 0 #5c0f18, 0 0 50px rgba(255,68,88,0.7)`,
          }}
        >
          {TOPN}
        </div>
      </div>
      <div style={{ position: "absolute", top: 1030, left: 0, right: 0, height: 560 }}>
        {fan.map((it, i) => {
          const p = usePop(18 + i * 4, 12);
          const rot = (i - 1) * 14;
          return (
            <div
              key={i}
              style={{
                position: "absolute",
                left: 540 - 170 + (i - 1) * 250,
                top: Math.abs(i - 1) * 40,
                transform: `rotate(${rot}deg) scale(${p})`,
                filter: "brightness(0.55) blur(1px)",
              }}
            >
              <Card it={it} width={340} shine={false} />
            </div>
          );
        })}
        <div
          style={{
            position: "absolute",
            top: 180,
            left: 0,
            right: 0,
            textAlign: "center",
            fontFamily: TITLE,
            fontSize: 220,
            color: WHITE,
            opacity: interpolate(frame, [30, 40], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
            textShadow: "0 0 40px rgba(0,0,0,0.9)",
          }}
        >
          ?
        </div>
      </div>
      <div style={{ position: "absolute", top: 1660, left: 0, right: 0, textAlign: "center", fontFamily: TEXT, fontWeight: 700, fontSize: 34, color: DIM }}>
        {data.date.replace(/-/g, "/")} 時点の相場
      </div>
    </AbsoluteFill>
  );
};

const RankScene: React.FC<{ it: Item; rank: number; scene: Scene }> = ({ it, rank, scene }) => {
  const frame = useCurrentFrame();
  const first = rank === 1;
  const card = usePop(2, first ? 9 : 12, first ? 0.9 : 0.7);
  const num = usePop(0, 11);
  const info = usePop(first ? 12 : 7, 13);
  const len = Math.round(scene.dur * FPS);
  const out = interpolate(frame, [len - 6, len], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const cardW = first ? 600 : rank <= 3 ? 540 : 500;
  const flash = first ? interpolate(frame, [0, 10], [1, 0], { extrapolateRight: "clamp" }) : 0;
  const rays = first ? frame * 0.6 : 0;
  return (
    <AbsoluteFill style={{ opacity: out }}>
      <Background glow={first ? "rgba(240,201,107,0.45)" : rank <= 3 ? "rgba(255,68,88,0.55)" : undefined} />
      {first ? (
        <AbsoluteFill style={{ alignItems: "center", justifyContent: "center" }}>
          <div
            style={{
              position: "absolute",
              top: 300,
              width: 1500,
              height: 1500,
              background: `repeating-conic-gradient(from ${rays}deg, rgba(240,201,107,0.22) 0deg 8deg, rgba(240,201,107,0) 8deg 20deg)`,
              borderRadius: "50%",
              maskImage: "radial-gradient(circle, black 0%, transparent 65%)",
              WebkitMaskImage: "radial-gradient(circle, black 0%, transparent 65%)",
            }}
          />
        </AbsoluteFill>
      ) : null}
      <Header />
      {/* 順位 */}
      <div
        style={{
          position: "absolute",
          top: 345,
          left: 0,
          right: 0,
          display: "flex",
          justifyContent: "center",
          transform: `translateX(${(1 - num) * -700}px) rotate(${(1 - num) * -10}deg)`,
        }}
      >
        <RankNumber rank={rank} size={first ? 200 : 170} />
      </div>
      {/* カード */}
      <div
        style={{
          position: "absolute",
          top: first ? 560 : 545,
          left: 540 - cardW / 2,
          transform: `translateX(${(1 - card) * 900}px) rotate(${(1 - card) * 25 + (first ? 0 : -2)}deg) scale(${0.7 + 0.3 * card})`,
        }}
      >
        <Card it={it} width={cardW} enterAt={2} shine={it.is_parallel || first} />
      </div>
      {/* 名前・種類・金額 */}
      <div
        style={{
          position: "absolute",
          top: first ? 1440 : 1330,
          left: 60,
          right: 60,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 18,
          opacity: info,
          transform: `translateY(${(1 - info) * 60}px)`,
        }}
      >
        <div style={{ fontFamily: TEXT, fontWeight: 900, fontSize: 76, color: WHITE, lineHeight: 1.1, textShadow: "0 4px 18px rgba(0,0,0,0.8)" }}>
          {baseName(it.name)}
        </div>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", justifyContent: "center" }}>
          {chips(it).map((c) => (
            <Chip key={c.label} label={c.label} kind={c.style} />
          ))}
        </div>
      </div>
      <div style={{ position: "absolute", top: first ? 1180 : 1100, left: 0, right: 0, opacity: info, transform: `scale(${0.8 + 0.2 * info})` }}>
        {/* 金額はカードの下端に重ねる（下の帯はアプリの表示で隠れるため） */}
        <div style={{ display: "flex", justifyContent: "center" }}>
          <div style={{ background: "rgba(13,10,11,0.82)", borderRadius: 28, padding: "18px 36px 16px", border: `3px solid ${GOLD_DEEP}` }}>
            <Price value={it.price ?? 0} at={first ? 12 : 7} size={first ? 132 : 112} label={priceLabel(it)} />
          </div>
        </div>
      </div>
      {flash ? <AbsoluteFill style={{ background: "#fff", opacity: flash }} /> : null}
    </AbsoluteFill>
  );
};

const Tease: React.FC = () => {
  const frame = useCurrentFrame();
  const pop = usePop(0, 9);
  const shake = Math.sin(frame * 1.7) * Math.min(14, frame * 0.25);
  const dots = ".".repeat(1 + (Math.floor(frame / 8) % 3));
  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ background: "#050404" }} />
      <AbsoluteFill style={{ background: "radial-gradient(circle at 50% 46%, rgba(240,201,107,0.28) 0%, rgba(5,4,4,0) 45%)" }} />
      <Embers count={50} strength={1.2} />
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", flexDirection: "column", gap: 40 }}>
        <div style={{ fontFamily: TEXT, fontWeight: 900, fontSize: 70, color: DIM, transform: `scale(${pop})` }}>そして…</div>
        <div style={{ transform: `translateX(${shake}px) scale(${pop})`, display: "flex", alignItems: "baseline" }}>
          <RankNumber rank={1} size={300} />
          <span style={{ fontFamily: TITLE, fontSize: 120, color: GOLD, marginLeft: 10 }}>は{dots}</span>
        </div>
        <div
          style={{
            width: 420,
            height: 610,
            borderRadius: 22,
            background: "linear-gradient(160deg, #2a1a1d, #0d0a0b)",
            border: `4px solid ${GOLD_DEEP}`,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontFamily: TITLE,
            fontSize: 260,
            color: GOLD,
            boxShadow: `0 0 ${40 + 30 * Math.abs(Math.sin(frame / 5))}px rgba(240,201,107,0.6)`,
            transform: `scale(${0.6 + 0.4 * pop})`,
          }}
        >
          ?
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

const ListScene: React.FC = () => {
  const frame = useCurrentFrame();
  const head = usePop(0, 12);
  return (
    <AbsoluteFill>
      <Background />
      <div style={{ position: "absolute", top: 140, left: 0, right: 0, textAlign: "center", transform: `scale(${head})` }}>
        <div style={{ fontFamily: TEXT, fontWeight: 900, fontSize: 40, color: GOLD, letterSpacing: "0.12em" }}>日輪バトルスラッシュ</div>
        <div style={{ fontFamily: TITLE, fontSize: 82, color: WHITE, lineHeight: 1.1, marginTop: 6 }}>
          {LABEL ? <span style={{ color: GOLD }}>{LABEL} </span> : null}高額カード <span style={{ color: RED_HOT }}>{TOPN}</span>
        </div>
        <div style={{ fontFamily: TEXT, fontWeight: 700, fontSize: 32, color: DIM, marginTop: 12 }}>
          {data.date.replace(/-/g, "/")} 時点・{LABEL ? "フリマの販売中の平均（出品0件は店の値段）" : HAS_SHOP ? "フリマの平均（出品が少ないカードは店の値段）" : "フリマで販売中の平均"}
        </div>
      </div>
      <div style={{ position: "absolute", top: 395, left: 70, right: 70, display: "flex", flexDirection: "column", gap: 8 }}>
        {data.items.map((it, i) => {
          const p = interpolate(frame, [4 + i * 2, 12 + i * 2], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
          const rank = i + 1;
          const top3 = rank <= 3;
          const kind =
            it.rarity === "PR"
              ? `PR・${PROMO_NUMBER[it.name] === "P02-003" ? "キャンペーン" : "プロモ"}`
              : `${it.rarity}${it.is_parallel ? " パラレル" : ""}${it.series ? `・${it.series}` : ""}`;
          return (
            <div
              key={i}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 20,
                padding: "6px 24px",
                borderRadius: 22,
                background: top3 ? "linear-gradient(90deg, rgba(240,201,107,0.22), rgba(240,201,107,0.06))" : "rgba(255,248,242,0.07)",
                border: top3 ? `2px solid ${GOLD_DEEP}` : "2px solid rgba(255,248,242,0.12)",
                opacity: p,
                transform: `translateX(${(1 - p) * 120}px)`,
              }}
            >
              <div style={{ fontFamily: TITLE, fontSize: 52, width: 76, textAlign: "center", color: top3 ? GOLD : WHITE }}>{rank}</div>
              <Img src={staticFile(imageFile(it))} style={{ width: 54, borderRadius: 6 }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontFamily: TEXT, fontWeight: 900, fontSize: 40, color: WHITE, lineHeight: 1.12 }}>{baseName(it.name)}</div>
                <div style={{ fontFamily: TEXT, fontWeight: 700, fontSize: 24, color: DIM }}>
                  {kind}
                  {(it as { price_source?: string }).price_source === "shop"
                    ? "・店の値段"
                    : (it as { asking_count?: number }).asking_count
                      ? `・出品${(it as { asking_count?: number }).asking_count}件`
                      : ""}
                </div>
              </div>
              <div style={{ fontFamily: TITLE, fontSize: 48, color: top3 ? GOLD : WHITE, fontVariantNumeric: "tabular-nums" }}>{yen(it.price ?? 0)}</div>
            </div>
          );
        })}
      </div>
      <div
        style={{
          position: "absolute",
          top: 1475,
          left: 0,
          right: 0,
          textAlign: "center",
          fontFamily: TEXT,
          fontWeight: 900,
          fontSize: 50,
          color: WHITE,
          opacity: interpolate(frame, [20, 28], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
        }}
      >
        <span style={{ color: GOLD }}>保存</span>して相場チェックに使ってね
      </div>
    </AbsoluteFill>
  );
};

const EndScene: React.FC = () => {
  const frame = useCurrentFrame();
  const a = usePop(0, 11);
  const b = usePop(8, 12);
  const glow = 0.6 + 0.4 * Math.abs(Math.sin(frame / 8));
  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ background: "#f7f5f2" }} />
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "flex-start", flexDirection: "column", paddingTop: 300, gap: 56 }}>
        <Img src={staticFile("img/hero.webp")} style={{ width: 1000, borderRadius: 32, transform: `scale(${a})`, boxShadow: "0 30px 70px rgba(0,0,0,0.25)" }} />
        <div style={{ fontFamily: TITLE, fontSize: 64, color: "#1c1d22", transform: `scale(${b})`, textAlign: "center", lineHeight: 1.3 }}>
          相場は<span style={{ color: RED }}>毎日更新</span>
        </div>
        <div
          style={{
            transform: `scale(${b})`,
            display: "flex",
            alignItems: "center",
            gap: 22,
            fontFamily: TEXT,
            fontWeight: 900,
            fontSize: 66,
            color: "#fff",
            background: `linear-gradient(90deg, ${RED}, #b32a38)`,
            padding: "26px 64px",
            borderRadius: 999,
            boxShadow: `0 0 ${40 * glow}px rgba(214,59,74,${0.6 * glow})`,
          }}
        >
          <svg width="60" height="60" viewBox="0 0 24 24">
            <circle cx="10" cy="10" r="7" stroke="#fff" strokeWidth="3" fill="none" />
            <line x1="15" y1="15" x2="22" y2="22" stroke="#fff" strokeWidth="3.4" strokeLinecap="round" />
          </svg>
          カドソバ
        </div>
        <div style={{ fontFamily: TITLE, fontSize: 60, color: "#1c1d22", transform: `scale(${b})` }}>kadosoba.com</div>
        <div style={{ fontFamily: TEXT, fontWeight: 700, fontSize: 25, color: "#6b6670", textAlign: "center", lineHeight: 1.7, marginTop: 6 }}>
          ※ 相場はフリマで販売中の出品の平均（{data.date.replace(/-/g, "/")}時点）による参考値です
          {LABEL ? "（出品が無いカードはショップの販売価格）" : HAS_SHOP ? "（出品が3件に満たないカードはショップの販売価格）" : ""}
          <br />
          {LABEL ? (
            <>
              ※ 稼働直後で出品が少なく、値段は大きく動きます
              <br />
            </>
          ) : null}
          非公式のファンサイトです　VOICEVOX:春日部つむぎ
          <br />
          ©吾峠呼世晴／集英社・アニプレックス・ufotable　©Konami Arcade Games
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------- 全体

export const RankingTop10: React.FC = () => {
  return (
    <AbsoluteFill style={{ background: BG }}>
      {/* BGM はユーザー指定の曲（2026-12-09、「BGM今後これに変えて」）。短ければくり返し、最後の1秒で消す。
          以前の自作 BGM（tools/make_bgm.py、太鼓の効果音つき）は使わない */}
      <Audio
        src={staticFile("audio/bgm-kimetsu.mp3")}
        loop
        volume={(f) => 0.2 * Math.min(1, Math.max(0, (Math.round(timeline.total * FPS) - f) / 30))}
      />
      {timeline.scenes.map((s) => {
        const from = Math.round(s.start * FPS);
        const len = Math.round(s.dur * FPS);
        let body: React.ReactNode = null;
        if (s.kind === "intro") body = <Intro />;
        else if (s.kind === "tease") body = <Tease />;
        else if (s.kind === "list") body = <ListScene />;
        else if (s.kind === "end") body = <EndScene />;
        else if (s.kind === "rank" && "rank" in s && s.rank) body = <RankScene it={data.items[s.rank - 1]} rank={s.rank} scene={s} />;
        return (
          <Sequence key={s.key} from={from} durationInFrames={len}>
            {body}
            <Sequence from={Math.round(0.12 * FPS)}>
              <Audio src={staticFile(`audio/narr-${s.key}.wav`)} volume={1} />
            </Sequence>
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
};

// 「前回からどれだけ動いた？」動画（Diff.tsx）でも同じ見た目を使う
export { BG, RED, RED_HOT, GOLD, GOLD_DEEP, WHITE, DIM, TITLE, TEXT, yen, ease, usePop, Background, Chip, Card, chips, EndScene };
