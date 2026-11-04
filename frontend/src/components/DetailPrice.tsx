"use client";

import { useState } from "react";
import { basisLabel, dayLabel, num, pickCondition, yen } from "@/lib/format";
import type { CardSummary, PricePoint } from "@/lib/types";
import { DiffCell, MiniChange } from "@/components/Badges";
import { PriceSection } from "@/components/PriceSection";
import { useUrlParams } from "@/lib/useUrlParams";

/**
 * 詳細ページの「状態タブ・相場のパネル・価格推移のグラフ」。
 *
 * 2026-11-04 まで、状態（美品／傷あり／すべて）を変えるとURL（?condition=）を
 * 変えてサーバーで作り直していた。見に来るたびにDB（Neon）が起きて料金が
 * かかるため、ページは毎日の更新のあとに1回だけ作る形にし（docs/03_todo.md の F2）、
 * 3つの状態の推移をまとめて受け取って、ここ（ブラウザ側）で切り替える。
 * URL の ?condition= と ?range= は今までどおり効く（共有したリンクもそのまま開ける）。
 */

// 状態が混ざると相場がぶれるので、既定は「美品」を見せる
export const CONDITIONS: [string, string][] = [
  ["mint", "美品"],
  ["damaged", "傷あり"],
  ["all", "すべて"],
];

const RANGE_KEYS = ["7d", "30d", "90d", "180d", "365d", "all"];

export type HistoryByCondition = Record<string, { points: PricePoint[]; error: string | null }>;

type Props = {
  card: CardSummary;
  histories: HistoryByCondition;
  /** PC幅でパネルの右端に出すショップ参考価格（無ければ null） */
  shopAside: React.ReactNode;
  /** 狭い画面でグラフの下に出すショップ参考価格（無ければ null） */
  shopBelow: React.ReactNode;
};

export function DetailPriceFromUrl(props: Props) {
  const params = useUrlParams();
  const condition = params.get("condition");
  const range = params.get("range");
  return (
    <DetailPrice
      // URL の条件が読めたら（組み立て直後のあと）作り直して、その条件で開く
      key={`${condition ?? ""}|${range ?? ""}`}
      {...props}
      initialCondition={condition}
      initialRange={range}
    />
  );
}

export function DetailPrice({
  card,
  histories,
  shopAside,
  shopBelow,
  initialCondition,
  initialRange,
}: Props & { initialCondition?: string | null; initialRange?: string | null }) {
  const [condition, setCondition] = useState(
    CONDITIONS.some(([c]) => c === initialCondition) ? (initialCondition as string) : "mint",
  );
  const range = RANGE_KEYS.includes(initialRange ?? "") ? (initialRange as string) : "30d";

  function pick(value: string) {
    setCondition(value);
    // 画面は作り直さず、URLの ?condition= だけ合わせておく（共有・再読み込みで同じ状態を開く）
    const url = new URL(window.location.href);
    url.searchParams.set("condition", value);
    window.history.replaceState(null, "", url.toString());
  }

  const history = histories[condition] ?? { points: [], error: null };
  const current = pickCondition(card.conditions, condition);
  // 大きく出すのは販売中の平均。出品が3件に満たなければ売れた価格の平均。
  const shownPrice = current?.display_price ?? null;
  const hasPrice = shownPrice !== null;
  const bySold = current?.display_basis === "sold";

  return (
    <>
      <div className="detail-price">
        {/* 状態の切り替え。美品と傷ありで相場は別に集計している */}
        <div className="segmented" style={{ marginBottom: 12 }}>
          {CONDITIONS.map(([value, label]) => (
            <button
              key={value}
              type="button"
              className={value === condition ? "active" : ""}
              onClick={() => pick(value)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className={`panel ${shopAside ? "has-shop" : ""}`}>
          <div className="price-main">
            {/* 状態はすぐ上のタブで示しているので、ここでは繰り返さない */}
            <div className="stat-label">{basisLabel(current?.display_basis)}</div>
            <div className={`price-hero ${hasPrice ? "" : "no-data"}`}>
              {hasPrice ? yen(shownPrice) : "データ無"}
            </div>
            {current?.display_date ? (
              <div className="price-asof">
                {dayLabel(current.display_date)}時点の相場（本日は出品・取引が不足）
              </div>
            ) : null}

            <div style={{ marginTop: 8 }} className="chip-row">
              {hasPrice && current ? (
                <DiffCell amount={current.diff_amount} ratio={current.diff_ratio} label={current.diff_label} />
              ) : null}
            </div>

            {hasPrice ? (
              <div className="stat-mini-row">
                <div className="stat-mini-item">
                  <span className="stat-mini-label">{bySold ? "取引件数" : "出品数"}</span>
                  <span className="stat-mini-value">
                    {num((bySold ? current?.sample_count : current?.asking_count) ?? 0)}件
                  </span>
                </div>
                <div className="stat-mini-item">
                  <span className="stat-mini-label">7日間</span>
                  <MiniChange
                    amount={current?.change_7d_amount ?? null}
                    ratio={current?.change_7d_ratio ?? null}
                  />
                </div>
                <div className="stat-mini-item">
                  <span className="stat-mini-label">30日間</span>
                  <MiniChange
                    amount={current?.change_30d_amount ?? null}
                    ratio={current?.change_30d_ratio ?? null}
                  />
                </div>
              </div>
            ) : null}

            {bySold ? (
              <div className="stat-note" style={{ marginTop: 10 }}>
                販売中の出品が3件未満のため、売れた価格の平均を表示
              </div>
            ) : null}
            {!hasPrice ? (
              <div className="stat-note" style={{ marginTop: 10 }}>
                {current?.asking_count
                  ? `出品中 ${current.asking_count}件（相場の表示は3件以上から）`
                  : "現在1件も出品されていません"}
              </div>
            ) : null}
          </div>

          {/* PC幅だけ、パネルの右端に置く（狭いときは CSS で隠れ、グラフの下に出る） */}
          {shopAside}
        </div>
      </div>

      {/* グラフは独立させる。スマホでは [画像｜価格] の下に全幅で置き、
          カードとグラフが1画面に収まるようにするため。 */}
      <div className="detail-chart">
        <PriceSection points={history.points} initialRange={range} error={history.error} />

        {/* PC幅ではパネルの右端に出す（上の aside）。狭い画面では、パネルの外・グラフのすぐ下 */}
        {shopBelow}
      </div>
    </>
  );
}
