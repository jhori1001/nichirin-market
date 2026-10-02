/**
 * カード保護グッズ（Amazonアソシエイト）の紹介リンク。
 *
 * 2026-10-02、ユーザーから商品名付きで確認したリンク（link.amazon、
 * Amazonの短縮リンク）。中にアソシエイトタグが埋め込まれているか
 * （短縮リンク作成時点で紐付いているか）は未確認。SITE.showProtectionGoods
 * を true にする前に、一度どれか踏んで確認してから公開する。
 */
export type ProtectionGood = {
  id: string;
  label: string;
  blurb: string;
  href: string;
};

export const PROTECTION_GOODS: ProtectionGood[] = [
  {
    id: "sleeve",
    label: "カードスリーブ",
    blurb: "汚れや擦れからカードを守る",
    href: "https://link.amazon/B08yPHG7z",
  },
  {
    id: "binder",
    label: "カードバインダー",
    blurb: "まとめて整理・保管できる",
    href: "https://link.amazon/B0dvK4Ysf",
  },
  {
    id: "loader",
    label: "カードローダー",
    blurb: "衝撃や折れからしっかり保護",
    href: "https://link.amazon/B09d9seWE",
  },
];
