/**
 * カード保護グッズ（Amazonアソシエイト）の紹介リンク。
 *
 * 2026-10-02、ユーザーから商品名付きで確認したリンク（amzlinks.in、
 * Amazonの短縮リンク。はじめ link.amazon と記録していたが、ドメインを
 * 書き違えていたため amzlinks.in に修正）。中にアソシエイトタグが
 * 埋め込まれているかは未確認。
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
    href: "https://amzlinks.in/B08yPHG7z",
  },
  {
    id: "binder",
    label: "カードバインダー",
    blurb: "まとめて整理・保管できる",
    href: "https://amzlinks.in/B0dvK4Ysf",
  },
  {
    id: "loader",
    label: "カードローダー",
    blurb: "衝撃や折れからしっかり保護",
    href: "https://amzlinks.in/B09d9seWE",
  },
];
