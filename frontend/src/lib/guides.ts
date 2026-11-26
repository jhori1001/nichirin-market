/**
 * ガイド（読み物）の一覧（2026-11-26〜）。
 *
 * AdSense の審査で「有用性の低いコンテンツ」とされたため、カードの数字だけでなく
 * 相場の読み方・買うときの注意などを文章で説明するページを足した。
 * 審査が済んだあとも残す（REVIEW_MODE とは関係なく出す）。
 */
export type Guide = {
  slug: string;
  title: string;
  description: string;
  /** 一覧に出す絵文字 */
  icon: string;
  updated: string;
};

export const GUIDES: Guide[] = [
  {
    slug: "how-to-read-prices",
    title: "相場の見方｜「販売中の平均」と出品数の読み方",
    description: "カードのページに出ている「販売中の平均」「出品数」「美品・傷あり」「ショップ参考価格」が何の数字なのか、どう見ればよいかをまとめました。",
    icon: "📈",
    updated: "2026-11-26",
  },
  {
    slug: "buying-checklist",
    title: "フリマでカードを買う前のチェックリスト",
    description: "型番・パラレル表記・状態の写真・送料・出品者の評価など、フリマでカードを買う前に確かめたいことを順番にまとめました。",
    icon: "✅",
    updated: "2026-11-26",
  },
  {
    slug: "rarity-parallel",
    title: "レアリティとパラレルの一覧｜弾ごとの枚数と相場の傾向",
    description: "当サイトに登録しているカードを、弾・レアリティ・パラレルごとに数えた一覧です。レアリティごとの相場の目安も載せています。",
    icon: "💎",
    updated: "2026-11-26",
  },
  {
    slug: "card-care",
    title: "カードをきれいに保つ保管と持ち運びのコツ",
    description: "スリーブ・ローダー・バインダーの使い分けや、湿気・日光への気をつけ方、郵送するときの包み方をまとめました。",
    icon: "🛡️",
    updated: "2026-11-26",
  },
];

export const guideBySlug = (slug: string) => GUIDES.find((g) => g.slug === slug);
