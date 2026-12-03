import { NextResponse } from "next/server";
import { fetchCards } from "@/lib/api";
import { cardImageUrl } from "@/lib/cardImage";
import { effectivePrice } from "@/lib/effectivePrice";

export const dynamic = "force-static";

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

// 静的書き出し（2026-11-23〜）なので ?n= は受け取れない。上位20件を /api/x-ranking.json として毎晩書き出し、
// 使う側（X 投稿は5件、ランキング動画は10件）が先頭から切って使う
const N = 20;

export async function GET() {
  const n = N;
  const res = await fetchCards({ per_page: 200, sort: "price_desc", long_term: true });
  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: 500 });
  }

  const priced = res.data.items.filter((c) => effectivePrice(c) !== null);
  const toItem = (c: (typeof priced)[number]) => {
    // ショップ参考価格で出しているカードは、前日比がフリマの出品状況に
    // 引きずられて実態とズレる（BigTile の useShop と同じ理由で、
    // 画面でも前日比を出していない）。投稿でもここは null のまま渡す。
    // バトルカードでもフリマの相場が出せない（出品が3件未満で display_price が無い）ときは、
    // effectivePrice が店の値段に落ちるので、ここも店の値段として扱う（2026-12-03、
    // 3弾の発売日に「フリマ」と書かれた店の値段が並んでいたのを直した）
    const useShop =
      c.shop_price !== null && (c.card_type === "support" || c.display_date !== null || c.display_price === null);
    return {
      name: c.name,
      card_id: c.card_id,
      price: effectivePrice(c),
      diff_amount: useShop ? null : c.diff_amount,
      diff_ratio: useShop ? null : c.diff_ratio,
      // ランキング動画で、カードの絵・レアリティを出すため（自前で配っている画像のパス）
      rarity: c.rarity,
      is_parallel: c.is_parallel,
      card_type: c.card_type,
      series: c.series,
      image: cardImageUrl(c, "front", "large"),
      price_source: useShop ? "shop" : "flea",
    };
  };
  const top5 = priced.slice(0, n).map(toItem);

  // 弾ごとの上位10件（2026-12-01〜）。新しい弾が出た直後に「3弾 高額カード TOP10（速報）」の
  // 動画をすぐ作るため（cm/tools/make_ranking_data.py --series 3弾）。並びは全体と同じ高い順
  const bySeries: Record<string, ReturnType<typeof toItem>[]> = {};
  for (const c of priced) {
    if (!c.series) continue;
    const list = (bySeries[c.series] ??= []);
    if (list.length < 10) list.push(toItem(c));
  }

  return NextResponse.json(
    { date: new Date().toISOString().slice(0, 10), items: top5, by_series: bySeries }
  );
}
