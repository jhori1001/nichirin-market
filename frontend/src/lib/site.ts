/**
 * サイトの基本情報。固定ページとフッターで共通して使う。
 *
 * 連絡先はドメイン取得後に差し替える。未設定のうちは画面に
 * 「準備中」と出して、嘘のアドレスを載せないようにしている。
 */

export const SITE = {
  name: "カドソバ",
  tagline: "トレーディングカードの相場と価格推移",
  owner: "わんころ",
  /** ドメインを取ったら info@example.com のような実アドレスに差し替える */
  email: "",
  /**
   * 検索エンジンに載せるかどうか。
   *
   * false のうちは robots.txt でも HTTPヘッダでも拒否する。
   * 公開の準備（ドメイン・カード画像の権利・Basic認証の解除）が
   * すべて済んだら true にする。ここ1か所で切り替わる。
   */
  isPublic: false,
  /** 公開URL。OGPと canonical に使う。独自ドメインに変えたらここも変える */
  url: "https://nichirin-market.vercel.app",
  /**
   * メルカリアンバサダーのアフィリエイトID。
   *
   * メルカリで一度リンクを作ると
   * https://jp.mercari.com/item/xxxx?afid=12345678910
   * の形で出てくる。その afid= のうしろの数字だけをここに入れる。
   * 入れるとカードごとに「メルカリで探す」ボタンが出る。
   * 空のままなら、そのボタンは出さない（IDの無いリンクを貼らないため）。
   */
  mercariAffiliateId: "1012987173",
  /** データの取得元。免責事項とプライバシーポリシーで参照する */
  sources: [
    { name: "KONAMI 公式カードリスト", what: "カード名・レアリティ・画像" },
    { name: "Yahoo!フリマ", what: "出品価格・取引価格" },
  ],
  /** 権利表記。非公式であることを必ず添える */
  rights: [
    "© 吾峠呼世晴／集英社・アニプレックス・ufotable",
    "© Konami Digital Entertainment",
  ],
} as const;

export const PAGES = [
  { href: "/about", label: "運営者情報" },
  { href: "/terms", label: "免責事項" },
  { href: "/privacy", label: "プライバシーポリシー" },
] as const;
