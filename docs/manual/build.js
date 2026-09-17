const fs = require("fs");
const {
  Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType,
  Table, TableRow, TableCell, WidthType, ShadingType, BorderStyle,
  PageBreak, TableOfContents, LevelFormat, PageOrientation, convertMillimetersToTwip,
} = require("docx");

// ---- 体裁 ----------------------------------------------------------------
const FONT = "Meiryo";
const INK = "1F2430";
const MUTED = "5B6472";
const ACCENT = "B02A37";   // サイトの赤
const RULE = "D5DAE1";
const HEAD_BG = "F2E9EA";
const ZEBRA = "F7F8FA";
const NOTE_BG = "FBF3E8";
const WARN_BG = "FAECEC";

// A4 210mm、左右マージン 18mm → 本文幅
const PAGE_W = convertMillimetersToTwip(210);
const MARGIN = convertMillimetersToTwip(18);
const BODY_W = PAGE_W - MARGIN * 2;

const t = (text, opt = {}) => new TextRun({ text, font: FONT, color: INK, size: 20, ...opt });

const p = (text, opt = {}) => new Paragraph({
  spacing: { after: 100, line: 300 },
  children: Array.isArray(text) ? text : [t(text, opt.run || {})],
  ...opt.para,
});

const h1 = (text) => new Paragraph({
  heading: HeadingLevel.HEADING_1,
  spacing: { before: 360, after: 160 },
  border: { bottom: { style: BorderStyle.SINGLE, size: 12, color: ACCENT, space: 6 } },
  children: [t(text, { size: 28, bold: true, color: ACCENT })],
});

const h2 = (text) => new Paragraph({
  heading: HeadingLevel.HEADING_2,
  spacing: { before: 260, after: 110 },
  children: [t(text, { size: 23, bold: true })],
});

const bullet = (text, level = 0) => new Paragraph({
  numbering: { reference: "dot", level },
  spacing: { after: 70, line: 290 },
  children: Array.isArray(text) ? text : [t(text)],
});

// instance を変えると番号が1から振り直される。
// 同じ instance のままだと、前の章の続き（7.8.9…）になってしまう。
const step = (text, instance = 0) => new Paragraph({
  numbering: { reference: "steps", level: 0, instance },
  spacing: { after: 90, line: 290 },
  children: Array.isArray(text) ? text : [t(text)],
});

const cell = (children, { w, bg, head = false, align } = {}) => new TableCell({
  width: { size: w, type: WidthType.DXA },
  shading: bg ? { type: ShadingType.CLEAR, fill: bg, color: "auto" } : undefined,
  margins: { top: 80, bottom: 80, left: 120, right: 120 },
  children: (Array.isArray(children) ? children : [children]).map((c) =>
    typeof c === "string"
      ? new Paragraph({
          alignment: align,
          spacing: { after: 0, line: 280 },
          children: [t(c, head ? { bold: true } : {})],
        })
      : c),
});

/** rows[0] を見出し行として、しま模様の表を作る */
function table(widths, rows) {
  return new Table({
    columnWidths: widths,
    width: { size: widths.reduce((a, b) => a + b, 0), type: WidthType.DXA },
    borders: {
      top: { style: BorderStyle.SINGLE, size: 4, color: RULE },
      bottom: { style: BorderStyle.SINGLE, size: 4, color: RULE },
      left: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
      right: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
      insideHorizontal: { style: BorderStyle.SINGLE, size: 2, color: RULE },
      insideVertical: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
    },
    rows: rows.map((cells, i) => new TableRow({
      tableHeader: i === 0,
      children: cells.map((c, j) => cell(c, {
        w: widths[j],
        bg: i === 0 ? HEAD_BG : (i % 2 === 0 ? ZEBRA : undefined),
        head: i === 0,
      })),
    })),
  });
}

/** 囲み。見出し＋本文 */
function callout(title, lines, tone = "note") {
  const bg = tone === "warn" ? WARN_BG : NOTE_BG;
  const bar = tone === "warn" ? ACCENT : "C98A3A";
  return new Table({
    columnWidths: [BODY_W],
    width: { size: BODY_W, type: WidthType.DXA },
    borders: {
      top: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
      bottom: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
      right: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
      left: { style: BorderStyle.SINGLE, size: 18, color: bar },
      insideHorizontal: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
      insideVertical: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
    },
    rows: [new TableRow({
      children: [new TableCell({
        width: { size: BODY_W, type: WidthType.DXA },
        shading: { type: ShadingType.CLEAR, fill: bg, color: "auto" },
        margins: { top: 140, bottom: 140, left: 200, right: 160 },
        children: [
          new Paragraph({ spacing: { after: 60 }, children: [t(title, { bold: true })] }),
          ...lines.map((line) => new Paragraph({
            spacing: { after: 40, line: 290 },
            children: Array.isArray(line) ? line : [t(line)],
          })),
        ],
      })],
    })],
  });
}

const gap = (size = 160) => new Paragraph({ spacing: { after: size }, children: [t("")] });

// ---- 中身 ----------------------------------------------------------------
const cover = [
  new Paragraph({ spacing: { before: 2600, after: 0 }, children: [t("取扱説明書", { size: 24, color: MUTED, characterSpacing: 60 })] }),
  new Paragraph({
    spacing: { before: 120, after: 0 },
    children: [t("カドソバ", { size: 72, bold: true, color: ACCENT })],
  }),
  new Paragraph({
    spacing: { before: 60, after: 240 },
    border: { bottom: { style: BorderStyle.SINGLE, size: 12, color: ACCENT, space: 10 } },
    children: [t("鬼滅の刃　日輪バトルスラッシュ　カード相場サイト", { size: 26, color: MUTED })],
  }),
  p([t("この冊子は、いまサイトがどう動いているか、何をどう手入れすればよいかを", { color: MUTED }),
     t("ひととおりまとめたものです。", { color: MUTED })]),
  p([t("しばらく離れたあとでも、ここだけ読めば作業を再開できることを目指しています。", { color: MUTED })]),
  gap(500),
  table([2400, BODY_W - 2400], [
    ["項目", "いまの状態"],
    ["サイトの住所", "kadosoba.com（まだ一般公開していません）"],
    ["公開状態", "Basic認証あり。中身は関係者しか見られません"],
    ["収録カード", "120枚（1弾 60枚 ／ 2弾 60枚）"],
    ["2弾の発売日", "2026年9月17日"],
    ["この冊子の日付", "2026年9月17日"],
  ]),
];

const body = [
  h1("1. このサイトは何をするものか"),
  p("『鬼滅の刃 日輪バトルスラッシュ』のカードが、いくらで売られ、いくらで売れているかを毎日記録して見せるサイトです。Yahoo!フリマの出品を毎日ひとつずつ見に行き、カードごとに集計しています。"),
  p("広告や紹介料での収益を見込んでいますが、まだ一般公開はしていません。"),
  gap(60),
  callout("いちばん大事な前提", [
    "会社のネットワークからは、データベースに直接つなげません（5432番ポートが塞がれています）。",
    "そのため、数字を確かめたいときも、データを直したいときも、必ず GitHub Actions のワークフローから行います。手元のパソコンから直につなごうとしないでください。",
  ], "warn"),

  h1("2. どこで何が動いているか"),
  table([1500, 3100, BODY_W - 4600], [
    ["役割", "使っているもの", "補足"],
    ["画面", "Vercel（Next.js）", "master に push すると自動で入れ替わります"],
    ["データ", "Neon（PostgreSQL・シンガポール）", "カードも出品も相場も、全部ここに入っています"],
    ["処理", "GitHub Actions（Python）", "自分のパソコンが消えていても動きます"],
    ["カード画像", "Neon の中（card_images）", "公式のサーバーには見に来た人を行かせません"],
    ["置き場所", "GitHub（jhori1001/nichirin-market）", "画面もデータ処理も同じ場所に入っています"],
  ]),
  gap(60),
  p("画面は Vercel から直接データベースを読みます。間に別のサーバーは挟んでいません。"),

  h1("3. 毎日ひとりでに動くもの"),
  p([t("日次更新", { bold: true }), t("（daily-update）が、毎日ひとりでに動きます。")]),
  gap(40),
  table([2400, BODY_W - 2400], [
    ["項目", "内容"],
    ["指定している時刻", "毎日 22:40（日本時間）"],
    ["実際に動く時刻", "翌 01:30〜04:00 ごろ。GitHub が混んでいると数時間遅れます"],
    ["かかる時間", "およそ 30〜40 分"],
  ]),
  gap(120),
  h2("中でやっていること（この順番）"),
  step("公式のカードリストを見て、増えたカードを登録する", 0),
  step("カード画像を公式から取って、自前のデータベースに置き直す", 0),
  step("売れた日がはっきりしない出品を、商品ページで確かめて埋める", 0),
  step("前回見えていたのに消えた出品を1件ずつ開いて、売れたのか取り下げたのかを確定させる", 0),
  step("保存してある出品を、いまの判定ルールで付け直す", 0),
  step("Yahoo!フリマを検索して販売中を記録し、その日の相場を計算する", 0),
  gap(60),
  callout("遅れても慌てないこと", [
    "GitHub の無料枠は混雑で数時間遅れることがあります。ホームの「最終更新」が前日のままでも、昼までに追いつくことがほとんどです。",
    "半日以上そのままなら、GitHub の Actions 画面で赤い印（失敗）が出ていないか見てください。",
  ]),

  h1("4. 手で流すもの"),
  p("GitHub の Actions 画面から、名前を選んで「Run workflow」で流します。"),
  gap(40),
  table([2700, 3900, 2000, BODY_W - 8600], [
    ["名前", "こんなときに使う", "入力", "外に出る"],
    ["日次更新", "その日のぶんを今すぐ取りたいとき", "なし", "出る"],
    ["DB調査", "数字がおかしい原因を探すとき", "カード番号（任意）", "出ない"],
    ["画面の疎通確認", "各ページがちゃんと開くか見たいとき", "カード番号", "出ない"],
    ["画面の写真を撮る", "見た目の崩れを確かめたいとき", "ページ・画面幅", "出ない"],
    ["出品の判定を付け直す", "判定ルールを変えたあと", "数えるだけか否か", "出ない"],
    ["カード番号と名前を登録する", "新しい弾のカード名を入れるとき", "書き込むか否か", "出ない"],
    ["カード画像の一覧表を作る", "カード名を読み取りたいとき", "表裏・1枚の枚数", "出ない"],
    ["カード画像を置き直す", "画像を入れ直したいとき", "なし", "出る"],
    ["DBマイグレーション", "自動。push で走ります", "なし", "出ない"],
  ]),
  gap(60),
  callout("「数えるだけ」を必ず先に", [
    "判定を付け直すワークフローには「数えるだけで保存しない」という入力があります。",
    "ルールを変えたら、まずこれを true のまま流して「何件が採用から外れるか」を見てください。思っていたより大きく動くときは、だいたいルールのほうが間違っています。",
  ]),

  new Paragraph({ children: [new PageBreak()] }),

  h1("5. 新しい弾が出たときの手順"),
  p("いちばん手が要る作業です。上から順にやれば終わります。"),
  gap(40),
  callout("なぜ手作業が要るのか", [
    "公式のカードリストには、カード番号もカード名も載っていません。画像しかありません。",
    "そのため、カード画像を見て人が読み取る必要があります。裏面の右上（サポートカードは右下）に番号が刷ってあります。表面には番号がありません。",
  ]),
  gap(120),
  step("公式にカードが増えるのを待つ。日次更新が自動で拾い、名前と番号が空のまま登録されます", 1),
  step([t("発売日をコードに書く。"), t("backend/app/services/listing_tracker.py", { font: "Consolas", size: 19 }), t(" の SERIES_RELEASED_ON に1行足します")], 1),
  step("「カード画像の一覧表を作る」を side=back で流し、できた PNG をダウンロードする", 1),
  step("画像を見て、カード番号と名前を読み取る", 1),
  step([t("読み取った内容を "), t("backend/data/card_master_add.csv", { font: "Consolas", size: 19 }), t(" に書く")], 1),
  step("「カード番号と名前を登録する」を、まず書き込みなしで流して、全部が1枚に絞り込めるか確かめる", 1),
  step("問題なければ、書き込みありでもう一度流す", 1),
  step("「DB調査」で、名前なし0枚・番号なし0枚になっていることを確かめる", 1),
  step("「日次更新」を手で1回流す。ここで初めて新しいカードの相場が付き始めます", 1),
  gap(120),
  h2("CSV の書き方"),
  p([t("列は "), t("key_prefix, card_id, name, is_parallel, rarity", { font: "Consolas", size: 19 }), t(" の5つです。")]),
  bullet([t("key_prefix", { font: "Consolas", size: 19 }), t("：一覧表の各カードの上に出ている英数字8文字をそのまま写します")]),
  bullet([t("rarity", { font: "Consolas", size: 19 }), t("：ふだんは空でかまいません。公式にレアリティが載っていないパラレル（URの★つき）だけ UR と書きます")]),
  bullet([t("is_parallel", { font: "Consolas", size: 19 }), t("：パラレルなら true、そうでなければ false")]),
  gap(80),
  callout("取り違えると相場が壊れます", [
    "カード番号は判定でいちばん重い手がかりです。合っていれば大きく加点し、別のカードの番号なら大きく減点します。",
    "分からないからといって仮の番号を入れないでください。1枚に絞り込めない行があると、登録そのものが止まるようにしてあります。それが正しい動きです。",
  ], "warn"),

  h1("6. 相場の決め方"),
  h2("画面に出している数字"),
  p("表に出しているのは「販売中の平均」です。いま出品されている値段の平均で、売れた値段ではありません。"),
  p("販売中の出品が足りないカードは「取引の平均」（実際に売れた値段の平均）に切り替わります。グラフの下に、どちらの数字かを書いてあります。"),
  gap(60),
  table([3000, 1500, BODY_W - 4500], [
    ["設定", "値", "意味"],
    ["集計する期間", "21日", "これより古い取引は使いません"],
    ["表に出すのに要る件数", "3件", "1〜2件では出しません。1人の値付けが相場に見えてしまうため"],
    ["1回に使う件数の上限", "30件", "多すぎると古いものに引きずられます"],
    ["外れ値の切り方", "中央値の0.5〜2.0倍", "桁違い（6倍以上）は無条件で捨てます"],
    ["画面で数字を持ち越す日数", "14日", "今日の相場が出ないカードは、直近の数字を日付つきで出します"],
  ]),

  h1("7. 出品を採るか採らないかの決め方"),
  p("商品名を点数にして、70点以上を採用します。"),
  gap(60),
  table([3400, 1300, BODY_W - 4700], [
    ["手がかり", "点", "説明"],
    ["カード番号が合っている", "+60", "いちばん強い手がかり"],
    ["名前とレアリティで1枚に決まる", "+40", "番号が無くても決まるとき"],
    ["カード名が入っている", "+20", ""],
    ["レアリティが合っている", "+10", ""],
    ["別のカードの番号が入っている", "-100", "ほぼ確実に別の商品"],
    ["別の弾だと書いてある", "-100", "2弾から追加"],
    ["他のキャラ名が入っている", "-100", "複数枚をまとめて売っている出品"],
    ["カード以外の商品", "-100", "フィギュア・ぬいぐるみ・アクスタなど"],
    ["ロケテスト版・プロモ", "-100", "値段の桁が違うため混ぜられません"],
    ["セット・まとめ・コンプ", "-50", ""],
    ["デッキ・おまけ・特典つき", "-30", "おまけのぶん値段が上がるため"],
  ]),
  gap(80),
  p([t("「フィギュアではありません」のように打ち消して書いてある場合は、減点しません。", { color: MUTED })]),

  new Paragraph({ children: [new PageBreak()] }),

  h1("8. 同じ名前のカードの見分け方"),
  p("2弾が出たことで、名前もレアリティもパラレル区分もまったく同じカードが、1弾と2弾の両方に存在するようになりました。120枚のうち64枚がこれに当たります。"),
  gap(40),
  table([2600, BODY_W - 2600], [
    ["例", "中身"],
    ["A01-001 と A02-001", "竈門炭治郎 UR"],
    ["A01-002 と A02-002", "竈門炭治郎 UR パラレル"],
    ["A01-012 と A02-012", "竈門炭治郎 SR"],
  ]),
  gap(120),
  h2("どう見分けているか（上から順に試します）"),
  step("カード番号が書いてある　→　それで決まり", 2),
  step("弾が書いてある（「2弾」「第2弾」「二弾」「A02」）　→　合えば採用、違えば別カードとして落とす", 2),
  step("相手の弾がまだ発売されていなかった頃の出品　→　その頃は1枚しか無かったので確定できる", 2),
  step("どれにも当てはまらない　→　どちらのカードにも入れない", 2),
  gap(100),
  callout("なぜ「どちらにも入れない」のか", [
    "以前はカード番号順に処理する都合で、手がかりの無い出品がすべて1弾側へ吸い込まれていました。つまり2弾の取引が1弾の相場に静かに混ざっていました。",
    "件数が減っても、混ざった数字を出さないほうを選んでいます。相場表として、正しさのほうが大事だからです。",
  ]),

  h1("9. 困ったときの調べ方"),
  table([3600, BODY_W - 3600], [
    ["知りたいこと", "使うもの"],
    ["ある1枚の中身を全部見たい", "「DB調査」にカード番号を入れて流す"],
    ["値上がり・値下がりが少ない理由", "「DB調査」の最後のほうに枚数の内訳が出ます"],
    ["ページがちゃんと開くか", "「画面の疎通確認」"],
    ["見た目が崩れていないか", "「画面の写真を撮る」（幅を390にするとスマホ表示）"],
    ["ルールを変えたら何件動くか", "「出品の判定を付け直す」を数えるだけで流す"],
    ["変な出品が混ざっていないか", "「DB調査」の「採用したものに怪しいタイトルが混ざっていないか」"],
  ]),
  gap(100),
  callout("よくある勘違い", [
    "「値下がりが2枚しか出ない」のは不具合ではありません。表に出しているのは販売中の平均なので、誰も出品も値下げもしなかったカードは1円も動きません。",
    "「グラフが点や短い線しかない」のも不具合ではありません。記録を始めたばかりのカードは、日数ぶんしか点がありません。日が経てば線になります。",
  ]),

  h1("10. やってはいけないこと"),
  bullet("Yahoo!フリマの、robots.txt で禁止されている検索（売却済みだけの絞り込みなど）を踏まないこと。いまの作りは全部これを避けてあります"),
  bullet("駿河屋を自動で見に行かないこと。利用規約の確認が済んでいません"),
  bullet("見に来た人のブラウザを、公式のサーバーに画像を取りに行かせないこと。画像は自前のデータベースから配っています"),
  bullet("会社のネットワークやサーバーを使わないこと。処理は全部 GitHub の上で動かします"),
  bullet("データベースのパスワードを、そのまま文字で書いたり貼ったりしないこと。GitHub の Secrets に入れてあります"),
  bullet("カード画像をリポジトリに入れないこと。画像はデータベースの中だけに置いています"),

  h1("11. 一般公開の前に残っていること"),
  table([900, 3300, BODY_W - 4200], [
    ["#", "やること", "状況"],
    ["A1", "管理画面を守る", "いまはサイト全体の認証に守られているだけ。認証を外すと誰でも開けます"],
    ["A2", "カード画像の権利を整理する", "公式サーバーへの負荷は解消済み。権利の扱いは未決着"],
    ["A2.5", "ロゴを見直すか決める", "未着手"],
    ["A6", "Basic認証を外す", "上が全部済んでから最後にやります"],
    ["A7", "広告・解析を入れたら表示を直す", "プライバシーポリシーが「使っていない」前提で書いてあります"],
    ["D1", "Google Search Console に登録する", "認証を外したあと"],
    ["B1", "駿河屋の買取価格を取り込む", "R・Cカードは取引が少なく、他の情報源がないと埋まりません"],
  ]),
  gap(120),
  h2("いま検討中のもの"),
  p("同じ名前のカードを画像で見分ける仕組みです。出品写真が1弾の絵と2弾の絵のどちらに近いかを比べます。絵柄がまったく違うので、理屈のうえでは見分けられます。"),
  p("番号が書いてある出品は正解が分かっているので、先にそれで「何%当たるか」を測ってから、入れるかどうかを決める予定です。"),
  gap(200),
  new Paragraph({
    alignment: AlignmentType.CENTER,
    border: { top: { style: BorderStyle.SINGLE, size: 4, color: RULE, space: 10 } },
    spacing: { before: 200 },
    children: [t("カドソバ 取扱説明書　2026年9月17日", { size: 18, color: MUTED })],
  }),
];

// ---- 組み立て ------------------------------------------------------------
const doc = new Document({
  styles: {
    default: {
      document: { run: { font: FONT, size: 20, color: INK } },
      heading1: { run: { font: FONT } },
      heading2: { run: { font: FONT } },
    },
  },
  numbering: {
    config: [
      {
        reference: "dot",
        levels: [
          { level: 0, format: LevelFormat.BULLET, text: "•", alignment: AlignmentType.LEFT,
            style: { paragraph: { indent: { left: 400, hanging: 220 } } } },
          { level: 1, format: LevelFormat.BULLET, text: "◦", alignment: AlignmentType.LEFT,
            style: { paragraph: { indent: { left: 760, hanging: 220 } } } },
        ],
      },
      {
        reference: "steps",
        levels: [
          { level: 0, format: LevelFormat.DECIMAL, text: "%1.", alignment: AlignmentType.LEFT,
            style: { paragraph: { indent: { left: 640, hanging: 440 } } } },
        ],
      },
    ],
  },
  sections: [
    {
      properties: {
        page: {
          size: { width: PAGE_W, height: convertMillimetersToTwip(297), orientation: PageOrientation.PORTRAIT },
          margin: { top: MARGIN, bottom: MARGIN, left: MARGIN, right: MARGIN },
        },
      },
      children: [
        ...cover,
        new Paragraph({ children: [new PageBreak()] }),
        new Paragraph({ spacing: { after: 200 }, children: [t("目次", { size: 28, bold: true, color: ACCENT })] }),
        new TableOfContents("目次", { hyperlink: true, headingStyleRange: "1-2" }),
        new Paragraph({ children: [new PageBreak()] }),
        ...body,
      ],
    },
  ],
});

Packer.toBuffer(doc).then((buf) => {
  fs.writeFileSync(process.argv[2], buf);
  console.log("wrote", process.argv[2], buf.length, "bytes");
});
