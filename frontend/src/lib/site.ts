/**
 * サイトの基本情報。固定ページとフッターで共通して使う。
 *
 * 連絡先はドメイン取得後に差し替える。未設定のうちは画面に
 * 「準備中」と出して、嘘のアドレスを載せないようにしている。
 */

/**
 * AdSense の審査中かどうか（2026-11-26、「有用性の低いコンテンツ」で落ちたため。ユーザー指示）。
 *
 * true のあいだは:
 *   - フリマの相場が無いカードのページを検索に出さない（noindex・サイトマップから外す）
 *   - （Amazon の保護グッズ紹介は 2026-12-09 から審査中でも出す。ユーザー指示）
 * **審査に受かったら false に戻す**（ユーザー指示「審査受かったら戻す」。ここ1か所で両方戻る）
 */
export const REVIEW_MODE = true;

export const SITE = {
  name: "カドソバ",
  tagline: "トレーディングカードの相場と価格推移",
  /**
   * 扱っているゲームの正式名称。
   *
   * 検索で打たれるのは「カドソバ」ではなく、こちらの名前。
   * ページの題名には必ずこれを入れる。入っていないと、
   * 「鬼滅の刃 カード 相場」のような検索に出てこない。
   */
  game: "鬼滅の刃 日輪バトルスラッシュ",
  /** 略称。正式名称より短く打たれることが多いので、説明文に混ぜる */
  gameShort: "バトスラ",
  /** ゲームの公式ページ。運営者情報から案内する */
  officialUrl: "https://p.eagate.573.jp/game/kimetsu/bslash/",
  owner: "カドソバ",
  /** 問い合わせ先。空のうちは画面に「準備中」と出す */
  email: "wanc0968@gmail.com",
  /**
   * 検索エンジンに載せるかどうか。
   *
   * false のうちは robots.txt でも HTTPヘッダでも拒否する。
   * 公開の準備（ドメイン・カード画像の権利・Basic認証の解除）が
   * すべて済んだら true にする。ここ1か所で切り替わる。
   */
  isPublic: true,
  /** 公開URL。OGPと canonical に使う */
  url: "https://kadosoba.com",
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
  /**
   * Google アナリティクス4の測定ID（G-で始まるもの）。
   * 空のままなら gtag.js は読み込まない（IDの無い計測タグを貼らないため）。
   */
  gaMeasurementId: "G-45NPMSKM91",
  /**
   * Google AdSense のサイト運営者ID（ca-pub- で始まるもの）。空なら AdSense のコードは読み込まない。
   * kadosoba.com（カドソバ・アイカツ共通）で審査を受ける（2026-11-16、ユーザー指示「googleadsense登録しよう」）。
   * ads.txt はドメインの一番上（カドソバの public/ads.txt）に置く
   */
  adsenseClientId: "ca-pub-9769231178612950",
  /**
   * カード保護グッズ（Amazonアソシエイト）紹介セクションを出すかどうか。
   * 2026-10-02 ユーザー指示により公開。
   */
  // 2026-12-09、ユーザー指示「アフィリエイトリンク、しまってあったから再度出して」で、審査中でも出す
  showProtectionGoods: true,
  /** データの取得元。免責事項とプライバシーポリシーで参照する */
  sources: [
    { name: "KONAMI 公式カードリスト", what: "カード名・レアリティ・画像" },
    { name: "Yahoo!フリマ", what: "出品価格・取引価格" },
  ],
  /** 権利表記。非公式であることを必ず添える */
  rights: [
    "© 吾峠呼世晴／集英社・アニプレックス・ufotable",
    "© 2026 Konami Arcade Games",
  ],
} as const;

/** 検索に出すカードか。審査中はフリマの相場があるカードだけ */
export function indexableCard(card: { display_price: number | null }): boolean {
  return !REVIEW_MODE || card.display_price != null;
}

export const PAGES = [
  // ガイドはコラムにまとめた（2026-12-14、アイカツと同じ）
  { href: "/column", label: "コラム" },
  { href: "/about", label: "運営者情報" },
  { href: "/terms", label: "利用規約" },
  { href: "/privacy", label: "プライバシーポリシー" },
] as const;
