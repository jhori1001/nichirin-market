"use client";

import { useCallback, useEffect, useState } from "react";
import type { CardSummary } from "@/lib/types";

/**
 * マイカードリスト。
 *
 * 持っているカードと枚数を、見ている人のブラウザの中だけに置く。
 * サーバーにも当サイトにも送らない。
 *
 * ログインを作らないのは、預かった時点で「他人の個人情報」になるため。
 * パスワードの保管も退会の受付も要るうえ、ここで欲しいのは
 * 「自分の持ち物に値段を付けて眺める」だけで、他人と共有する必要がない。
 *
 * 代わりに、端末を変えると引き継げない。将来ここを直すなら、
 * リストをURLに詰めて書き出す形（共有リンク）が次に軽い。
 */

const KEY = "kadosoba.mylist.v1";

/** 同じ画面の別の場所（ヘッダーの数など）へ変更を伝えるための合図 */
const EVENT = "kadosoba:mylist";

/** カードの鍵 → 持っている枚数。0枚は持たない（消す） */
export type MyList = Record<string, number>;

/** 1カードにつき数えられる上限。打ち間違いで桁が増えるのを防ぐ */
export const MAX_QTY = 99;

/**
 * リストに使う鍵。
 *
 * URLと同じ並び（カード番号を優先）にしておく。番号が後から入っても
 * 迷子にならないよう、番号が無いカードは KONAMI の画像キーで持つ。
 */
export function listKey(card: Pick<CardSummary, "card_id" | "konami_image_key">): string {
  return card.card_id ?? card.konami_image_key;
}

function read(): MyList {
  // ブラウザによっては、プライベート表示などで読み書き自体が例外になる
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return {};

    // 手で書き換えられていても壊れないよう、数として読めるものだけ拾う
    const out: MyList = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      const qty = Math.floor(Number(value));
      if (Number.isFinite(qty) && qty > 0) out[key] = Math.min(qty, MAX_QTY);
    }
    return out;
  } catch {
    return {};
  }
}

function write(next: MyList): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // 保存できない設定の端末では、その画面の中だけ反映されて終わる
  }
  window.dispatchEvent(new CustomEvent(EVENT));
}

/**
 * リストを読み書きする。
 *
 * サーバー側では中身が分からないので、最初は必ず空で描く。
 * ready が true になってから本当の中身に差し替える
 * （最初から読もうとすると、サーバーの描画とずれて警告が出る）。
 */
export function useMyList() {
  const [items, setItems] = useState<MyList>({});
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setItems(read());
    setReady(true);

    const sync = () => setItems(read());
    // 同じ画面の別の場所から変わったとき
    window.addEventListener(EVENT, sync);
    // 別のタブで変わったとき
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const setQty = useCallback((key: string, qty: number) => {
    const next = read();
    const fixed = Math.max(0, Math.min(Math.floor(qty), MAX_QTY));
    if (fixed === 0) delete next[key];
    else next[key] = fixed;
    write(next);
    setItems(next);
  }, []);

  const clear = useCallback(() => {
    write({});
    setItems({});
  }, []);

  return { items, ready, setQty, clear };
}
