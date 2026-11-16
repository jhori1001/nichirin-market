import type { CardSummary } from "@/lib/types";

/**
 * 値上がり順・値下がり順で選べる期間（日）。2026-11-16、ユーザー指示「1日・7日・30日・60日・90日に分けて」（アイカツと同じ）。
 * 1日は前日比（diff_*）、ほかは「すべて」の状態の N 日前との差（change_Nd_*。いずれも販売中の平均どうし）。
 */
export const CHANGE_PERIODS = [1, 7, 30, 60, 90] as const;
export type ChangePeriod = (typeof CHANGE_PERIODS)[number];

export function pickPeriod(value: string | null | undefined): ChangePeriod {
  const n = Number(value);
  return (CHANGE_PERIODS as readonly number[]).includes(n) ? (n as ChangePeriod) : 1;
}

export function periodChange(card: CardSummary, d: ChangePeriod): { amount: number | null; ratio: number | null } {
  if (d === 1) return { amount: card.diff_amount, ratio: card.diff_ratio };
  const all = card.conditions.find((c) => c.grade === "all");
  if (!all) return { amount: null, ratio: null };
  const amount = all[`change_${d}d_amount` as const];
  const ratio = all[`change_${d}d_ratio` as const];
  return { amount, ratio };
}
