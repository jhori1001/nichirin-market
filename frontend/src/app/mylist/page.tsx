import type { Metadata } from "next";
import { fetchCards } from "@/lib/api";
import { ErrorBox } from "@/components/ErrorBox";
import { MyListView } from "@/components/MyListView";

export const dynamic = "force-dynamic";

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
  const res = await fetchCards({ per_page: 200, sort: "card_id", long_term: true });

  return (
    <>
      <div className="section-head accent-price" style={{ marginTop: 4 }}>
        <h1 className="section-head-title">
          マイカードリスト <small>持っているカードの総資産</small>
        </h1>
      </div>

      {res.ok ? <MyListView cards={res.data.items} /> : <ErrorBox error={res.error} />}

      <div className="home-note">
        登録した内容は、この端末のブラウザの中だけに保存しています。当サイトのサーバーには送っていません。
        ブラウザの履歴やサイトデータを消すと、一緒に消えます。別の端末には引き継がれません。
      </div>
    </>
  );
}
