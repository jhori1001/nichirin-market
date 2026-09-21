"use client";

import Link from "next/link";
import { num, yen } from "@/lib/format";
import { listKey, useMyList } from "@/lib/mylist";
import type { CardSummary } from "@/lib/types";
import { CardArt } from "@/components/CardThumb";
import { OwnStepper } from "@/components/OwnStepper";

/**
 * マイカードリストの中身。
 *
 * どのカードを持っているかはブラウザの中にしかないので、
 * サーバーは全カードを渡すだけにして、絞り込みはここでやる。
 * 60枚ほどしかないため、全部渡しても重くならない。
 */
export function MyListView({ cards }: { cards: CardSummary[] }) {
  const { items, ready, setQty, clear } = useMyList();

  // 読み込む前に「1枚もありません」と出すと、持っている人を驚かせる
  if (!ready) {
    return <div className="empty">読み込んでいます…</div>;
  }

  const rows = cards
    .map((card) => {
      const key = listKey(card);
      const qty = items[key] ?? 0;
      // 総資産は、ほかの画面と同じ相場（販売中の平均、無ければ売れた価格の平均）で数える
      const price = card.display_price;
      return {
        card,
        key,
        qty,
        price,
        subtotal: price !== null ? price * qty : null,
        diff: card.diff_amount !== null ? card.diff_amount * qty : null,
      };
    })
    .filter((row) => row.qty > 0)
    // 金額の大きい順。相場が出ていないカードは下にまとめる
    .sort((a, b) => (b.subtotal ?? -1) - (a.subtotal ?? -1));

  if (rows.length === 0) {
    return (
      <div className="mylist-empty">
        <p>まだ1枚も登録されていません。</p>
        <p className="mylist-empty-note">
          カードの一覧や詳細のページにある「持ってる」を押すと、ここに溜まります。
        </p>
        <Link href="/cards" className="hero-cta">
          カードを探す <span aria-hidden="true">→</span>
        </Link>
      </div>
    );
  }

  const total = rows.reduce((sum, r) => sum + (r.subtotal ?? 0), 0);
  const totalQty = rows.reduce((sum, r) => sum + r.qty, 0);
  const diff = rows.reduce((sum, r) => sum + (r.diff ?? 0), 0);
  // 相場が出ていないカードは総資産に入っていない。黙って0円で数えると、
  // 持っているのに合計が増えないのを不具合だと思わせてしまう
  const unpriced = rows.filter((r) => r.price === null).reduce((sum, r) => sum + r.qty, 0);

  return (
    <>
      <div className="panel mylist-summary">
        <div className="stat-label">総資産</div>
        <div className="price-hero">{yen(total)}</div>
        <div className="mylist-diff">
          {diff !== 0 ? (
            <span className={diff > 0 ? "diff-up" : "diff-down"}>
              前日比 {diff > 0 ? "+" : ""}
              {yen(diff)}
            </span>
          ) : (
            <span className="diff-none">前日比 —</span>
          )}
        </div>

        <div className="stat-mini-row">
          <div className="stat-mini-item">
            <span className="stat-mini-label">合計枚数</span>
            <span className="stat-mini-value">{num(totalQty)}枚</span>
          </div>
          <div className="stat-mini-item">
            <span className="stat-mini-label">種類</span>
            <span className="stat-mini-value">{num(rows.length)}種</span>
          </div>
          <div className="stat-mini-item">
            <span className="stat-mini-label">相場なし</span>
            <span className="stat-mini-value">{num(unpriced)}枚</span>
          </div>
        </div>
      </div>

      <div className="mylist-rows">
        {rows.map((row) => (
          <div key={row.key} className="mylist-row">
            <Link href={`/cards/${encodeURIComponent(row.key)}`} className="mylist-row-art">
              <CardArt card={row.card} showChips={false} />
            </Link>

            <div className="mylist-row-body">
              <Link href={`/cards/${encodeURIComponent(row.key)}`} className="mylist-row-name">
                {row.card.name ?? "（名称未入力）"}
              </Link>
              <div className="chip-row">
                <span className="badge mono">{row.card.card_id ?? "ID未設定"}</span>
                {row.card.rarity ? <span className="badge">{row.card.rarity}</span> : null}
                {row.card.is_parallel ? (
                  <span className="badge badge-parallel">パラレル</span>
                ) : null}
              </div>

              <div className="mylist-row-money">
                <span className="mylist-unit">
                  1枚 {row.price !== null ? yen(row.price) : "データ無"}
                </span>
                <span className="mylist-subtotal">
                  {row.subtotal !== null ? yen(row.subtotal) : "データ無"}
                </span>
              </div>

              <div className="mylist-row-actions">
                <OwnStepper cardKey={row.key} />
                <button
                  type="button"
                  className="mylist-remove"
                  onClick={() => setQty(row.key, 0)}
                >
                  削除
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="mylist-footer">
        <button
          type="button"
          className="mylist-clear"
          onClick={() => {
            if (window.confirm("登録したカードを全部消します。元に戻せません。")) clear();
          }}
        >
          リストを空にする
        </button>
      </div>
    </>
  );
}
