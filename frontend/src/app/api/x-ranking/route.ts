import { NextResponse } from "next/server";
import { fetchCards } from "@/lib/api";
import { effectivePrice } from "@/lib/effectivePrice";

export const dynamic = "force-dynamic";

/**
 * X（旧Twitter）への自動投稿（backend/app/jobs/post_x_ranking.py）が読む、
 * 総合ランキング上位5件のJSON。
 *
 * 価格・順位の計算ロジックをPython側に二重実装すると、サイトの表示と
 * ズレたときに気づけない（effectivePrice・前日比の基準など、これまで
 * 何度も調整してきた）。サイトが実際に使っている getCards/effectivePrice を
 * そのまま呼び、同じ数字をJSONで返すだけにする。
 *
 * 認証は無し。ランキングページで誰でも見られる内容と同じなので、
 * JSONにしても新しく何かが漏れるわけではない。
 */
export async function GET() {
  const res = await fetchCards({ per_page: 200, sort: "price_desc", long_term: true });
  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: 500 });
  }

  const priced = res.data.items.filter((c) => effectivePrice(c) !== null);
  const top5 = priced.slice(0, 5).map((c) => {
    // ショップ参考価格で出しているカードは、前日比がフリマの出品状況に
    // 引きずられて実態とズレる（BigTile の useShop と同じ理由で、
    // 画面でも前日比を出していない）。投稿でもここは null のまま渡す。
    const useShop = c.shop_price !== null && (c.card_type === "support" || c.display_date !== null);
    return {
      name: c.name,
      card_id: c.card_id,
      price: effectivePrice(c),
      diff_amount: useShop ? null : c.diff_amount,
      diff_ratio: useShop ? null : c.diff_ratio,
    };
  });

  return NextResponse.json({ date: new Date().toISOString().slice(0, 10), items: top5 });
}
