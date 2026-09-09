"use client";

import { useMemo, useState } from "react";
import { dayLabel, exclusionLabel, num, yen } from "@/lib/format";
import type { SaleListingOut } from "@/lib/types";

/**
 * 出品・取引の内訳。
 *
 * 「なぜこの相場になったか」を確かめる表なので、絞り込みと並べ替えができないと
 * 使いものにならない（80件を目で追うことになる）。
 * データは最初にまとめて受け取り、切り替えはブラウザ側だけで行う。
 * サーバーへ行かないので、押した瞬間に切り替わる。
 */

/** 1回に見せる件数。全部出すと100件超えて読めない */
const PAGE = 10;

const STATUS: [string, string][] = [
  ["all", "すべて"],
  ["sold", "売却済み"],
  ["open", "販売中"],
];

const GRADE: [string, string][] = [
  ["all", "すべて"],
  ["mint", "完美品"],
  ["good", "美品"],
  ["damaged", "傷あり"],
];

const SORT: [string, string][] = [
  ["date", "新しい順"],
  ["price_desc", "価格が高い順"],
  ["price_asc", "価格が安い順"],
];

/** 表では状態を2区分に丸める。「目立った傷や汚れなし」などをそのまま出すと
 *  スマホで表が横にはみ出すため。元の文言はマウスを乗せると出る。 */
const GRADE_LABEL: Record<string, string> = {
  mint: "完美品",
  good: "美品",
  damaged: "傷あり",
};

/** 状態の色。完美品＝無色、美品＝黄、傷あり＝赤で、下に行くほど目に付くようにする */
const GRADE_TONE: Record<string, string> = {
  good: "badge-mid",
  damaged: "badge-low",
};

const STATUS_LABEL: Record<string, string> = {
  open: "販売中",
  sold: "売却済み",
  withdrawn: "取消",
  unknown: "不明",
};

/** 並べ替えに使う日付。売却済みは成約日、販売中は最後に見た日。 */
function timeOf(item: SaleListingOut): number {
  const raw = item.sold_at ?? item.collected_at;
  const t = raw ? Date.parse(raw) : NaN;
  return Number.isNaN(t) ? 0 : t;
}

export function SalesTable({ items }: { items: SaleListingOut[] }) {
  const [status, setStatus] = useState("all");
  const [grade, setGrade] = useState("all");
  const [sort, setSort] = useState("date");
  const [showExcluded, setShowExcluded] = useState(true);
  const [shown, setShown] = useState(PAGE);

  const rows = useMemo(() => {
    let list = items;
    if (status !== "all") list = list.filter((i) => i.listing_status === status);
    if (grade !== "all") list = list.filter((i) => i.condition_grade === grade);
    if (!showExcluded) list = list.filter((i) => i.is_adopted);

    const sorted = [...list];
    if (sort === "price_desc") sorted.sort((a, b) => b.price - a.price);
    else if (sort === "price_asc") sorted.sort((a, b) => a.price - b.price);
    else sorted.sort((a, b) => timeOf(b) - timeOf(a));
    return sorted;
  }, [items, status, grade, sort, showExcluded]);

  // 絞り込みを変えたら先頭に戻す
  const visible = rows.slice(0, shown);

  // 絞り込んだ結果の内訳。表と数字が食い違わないようここで数える
  const adopted = rows.filter((i) => i.is_adopted).length;

  return (
    <>
      <div className="table-filters">
        <div className="filter-row">
          <span className="filter-label">種別</span>
          <div className="segmented tone-status">
            {STATUS.map(([value, label]) => (
              <button
                key={value}
                type="button"
                className={value === status ? "active" : ""}
                onClick={() => {
                  setStatus(value);
                  setShown(PAGE);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="filter-row">
          <span className="filter-label">状態</span>
          <div className="segmented tone-grade">
            {GRADE.map(([value, label]) => (
              <button
                key={value}
                type="button"
                className={value === grade ? "active" : ""}
                onClick={() => {
                  setGrade(value);
                  setShown(PAGE);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="filter-row wide">
          <span className="filter-label">並び順</span>
          <div className="segmented tone-sort">
            {SORT.map(([value, label]) => (
              <button
                key={value}
                type="button"
                className={value === sort ? "active" : ""}
                onClick={() => setSort(value)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="filter-foot">
          <label className="control-check">
            <input
              type="checkbox"
              checked={showExcluded}
              onChange={(e) => setShowExcluded(e.target.checked)}
            />
            除外したものも表示
          </label>
          <span className="filter-count">
            {num(rows.length)}件
            {showExcluded ? <span className="faint">／ 採用 {num(adopted)}件</span> : null}
          </span>
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="empty">この条件に合う出品はありません。</div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>種別</th>
                <th>日付</th>
                <th>状態</th>
                <th className="num">価格</th>
                <th className="col-title">商品タイトル</th>
                <th className="col-link" />
                <th className="col-verdict">判定</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((item) => (
                <tr
                  key={item.id}
                  style={item.is_adopted ? undefined : { opacity: 0.55 }}
                >
                  <td>
                    <span
                      className={`badge ${item.listing_status === "sold" ? "badge-high" : ""}`}
                    >
                      {STATUS_LABEL[item.listing_status] ?? item.listing_status}
                    </span>
                  </td>
                  <td className="nowrap faint">
                    {dayLabel(item.sold_at ?? item.collected_at)}
                  </td>
                  <td>
                    {/* Yahoo!フリマの長い文言（「目立った傷や汚れなし」など）は
                        横幅を食うだけなので、集計と同じ2区分にまとめて出す */}
                    <span
                      className={`badge ${GRADE_TONE[item.condition_grade] ?? ""}`}
                      title={item.item_condition_label ?? undefined}
                    >
                      {GRADE_LABEL[item.condition_grade] ?? "不明"}
                    </span>
                  </td>
                  <td className="num">
                    <strong>{yen(item.price)}</strong>
                  </td>
                  {/* 幅に余裕があるPCは商品名をそのまま出す。押すと開けると
                      分かるよう、色と下線と ↗ を付けている。
                      スマホは商品名が長すぎて表がはみ出すので、ボタンだけにする。 */}
                  <td className="col-title title-cell">
                    {item.url ? (
                      <a className="title-link" href={item.url} target="_blank" rel="noreferrer">
                        {item.title ?? item.external_id}
                        <span className="title-link-mark" aria-hidden="true">
                          ↗
                        </span>
                      </a>
                    ) : (
                      (item.title ?? item.external_id)
                    )}
                  </td>
                  <td className="col-link">
                    {item.url ? (
                      <a
                        className="see-btn"
                        href={item.url}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={`${item.title ?? item.external_id} をYahoo!フリマで見る`}
                      >
                        Yahooフリマで見る
                      </a>
                    ) : null}
                  </td>
                  <td className="col-verdict">
                    {item.is_adopted ? (
                      <span className="badge badge-high">採用</span>
                    ) : (
                      <span className="badge">{exclusionLabel(item.exclusion_reason)}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {rows.length > visible.length ? (
        <button type="button" className="more-btn" onClick={() => setShown(shown + PAGE)}>
          さらに{Math.min(PAGE, rows.length - visible.length)}件を見る
          <span className="faint">（残り {num(rows.length - visible.length)}件）</span>
        </button>
      ) : null}
    </>
  );
}
