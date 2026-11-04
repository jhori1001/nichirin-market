import type { Metadata } from "next";
import { fetchAllCards, orThrow } from "@/lib/api";
import { MyListView } from "@/components/MyListView";

// 毎日の更新のあとに1回だけ作り、あとは作り置きを出す（docs/03_todo.md の F2）。
// 持っているカードはブラウザの中にあるので、サーバーで作り直す必要は元々無い。
export const dynamic = "force-static";
export const revalidate = false;

export const metadata: Metadata = {
  title: "マイカードリスト｜カドソバ",
  description: "持っているカードを登録して、いまの相場で総資産を出します。",
  // 中身は見ている人のブラウザの中にしかなく、検索から来ても空のページしか出ない
  robots: { index: false, follow: false },
};

/**
 * マイカードリストのページ。
 *
 * 持っているカードは見ている人のブラウザの中にあり、サーバーからは見えない。
 * ここでは全カードの相場を渡すだけにして、絞り込みと合計は画面側でやる。
 */
export default async function MyListPage() {
  // 取れなければ作り置きを更新しない（前の日のページが出続ける）
  const cards = orThrow(await fetchAllCards({ sort: "card_id", long_term: true }));

  return (
    <>
      <div className="section-head accent-price" style={{ marginTop: 4 }}>
        <h1 className="section-head-title">
          マイカードリスト <small>持っているカードの総資産</small>
        </h1>
      </div>

      <MyListView cards={cards} />

      <div className="home-note">
        登録した内容は、この端末のブラウザの中だけに保存しています。当サイトのサーバーには送っていません。
        ブラウザの履歴やサイトデータを消すと、一緒に消えます。別の端末には引き継がれません。
      </div>
    </>
  );
}
