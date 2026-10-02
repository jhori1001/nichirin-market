/**
 * カード保護グッズ（Amazonアソシエイト）の紹介リンク。
 *
 * href はまだ仮。4本メモしてもらったリンクのうち1本（公式攻略本）は対象外で、
 * 残り3本のどれがスリーブ／バインダー／ローダーに対応するかと、
 * アソシエイトタグ（?tag=…）が付いているかを確認してから差し替える。
 * SITE.showProtectionGoods が true になるまでは画面に出ない。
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
    href: "#",
  },
  {
    id: "binder",
    label: "カードバインダー",
    blurb: "まとめて整理・保管できる",
    href: "#",
  },
  {
    id: "loader",
    label: "カードローダー",
    blurb: "衝撃や折れからしっかり保護",
    href: "#",
  },
];
