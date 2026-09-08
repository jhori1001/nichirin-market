import { yen } from "@/lib/format";

export function RarityBadge({ rarity, isParallel }: { rarity: string | null; isParallel: boolean }) {
  if (!rarity && !isParallel) return <span className="muted">—</span>;
  return (
    <>
      {rarity ? (
        <span className={`badge ${rarity === "UR" ? "badge-ur" : ""}`}>{rarity}</span>
      ) : null}
      {isParallel ? <span className="badge badge-parallel">パラレル</span> : null}
    </>
  );
}

/** サンプル数からの信頼度。DB側で計算済みの文字列をそのまま色分けする。 */
export function ConfidenceBadge({
  confidence,
  sampleCount,
}: {
  confidence: string | null;
  sampleCount: number | null;
}) {
  if (!confidence) return <span className="muted">—</span>;
  const cls =
    confidence === "高"
      ? "badge-high"
      : confidence === "中"
        ? "badge-mid"
        : confidence === "低" || confidence === "参考価格"
          ? "badge-low"
          : "";
  const suffix = sampleCount !== null && sampleCount > 0 ? ` ${sampleCount}件` : "";
  return <span className={`badge ${cls}`}>{confidence + suffix}</span>;
}

/**
 * 詳細ページの価格パネル用。7日間・30日間の変動。
 *
 * 金額と率は同じ行に置く。狭い画面で段が増えると、
 * 隣の「データ数」と高さが揃わず、余白だけが残るため。
 */
export function MiniChange({ amount, ratio }: { amount: number | null; ratio: number | null }) {
  if (amount === null || ratio === null) {
    return <span className="stat-mini-value diff-none">—</span>;
  }
  const cls = amount > 0 ? "diff-up" : amount < 0 ? "diff-down" : "diff-none";
  const sign = amount > 0 ? "+" : "";
  return (
    <span className={cls}>
      <span className="stat-mini-value">
        {sign}
        {yen(amount)}
      </span>
      <span className="stat-mini-pct">
        {sign}
        {ratio.toFixed(1)}%
      </span>
    </span>
  );
}

/** 前日比。データが無い場合は「比較データなし」をそのまま出す。 */
export function DiffCell({
  amount,
  ratio,
  label,
}: {
  amount: number | null;
  ratio: number | null;
  label: string;
}) {
  if (amount === null || ratio === null) {
    return <span className="diff-none">{label}</span>;
  }
  const cls = amount > 0 ? "diff-up" : amount < 0 ? "diff-down" : "diff-none";
  const sign = amount > 0 ? "+" : "";
  // API 側の diff_label と表記を揃えるため、小数第1位まで必ず出す（20 ではなく 20.0）
  return (
    <span className={cls}>
      {sign}
      {yen(amount)} ({sign}
      {ratio.toFixed(1)}%)
    </span>
  );
}
