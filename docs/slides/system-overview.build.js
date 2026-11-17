const pptxgen = require("pptxgenjs");
const { applyTheme } = require("/root/.claude/skills/synced/068865e9-a091-4f52-bc60-7768f232321a_c3eaf8a9-0a0f-4311-abf8-4beb7c588b5a/pptx/scripts/apply_theme.js");

const THEME = {
  name: "Kadosoba System",
  headFontFace: "Yu Gothic",
  bodyFontFace: "Yu Gothic",
  colors: {
    dk1: "1F2433", lt1: "FFFFFF", dk2: "26304F", lt2: "F2F4F8",
    accent1: "E4572E", // 日輪の朱
    accent2: "26304F", // 藍
    accent3: "EC6A9C", // アイカツのピンク
    accent4: "2E9E6E", // 緑（OK）
    accent5: "F2A93B", // 黄（注意）
    accent6: "8A93A6", // 灰
    hlink: "E4572E", folHlink: "8A93A6",
  },
};
const HEX = { ink: "1F2433", navy: "26304F", red: "E4572E", pink: "EC6A9C", green: "2E9E6E", amber: "F2A93B", gray: "8A93A6", pale: "F2F4F8", grid: "DDE1E8" };

const pres = new pptxgen();
pres.layout = "LAYOUT_WIDE"; // 13.333 x 7.5
pres.theme = { headFontFace: THEME.headFontFace, bodyFontFace: THEME.bodyFontFace };
pres.title = "カドソバ・アイカツ図鑑 システムのしくみ";
const C = pres.SchemeColor;
const W = 13.333;

pres.defineSlideMaster({
  title: "TITLE",
  background: { color: C.text2 },
  objects: [
    { placeholder: { options: { name: "title", type: "title", x: 0.8, y: 2.3, w: 11.7, h: 1.4, fontSize: 44, bold: true, color: C.background1, valign: "middle", align: "left" }, text: "タイトル" } },
    { placeholder: { options: { name: "body", type: "body", x: 0.8, y: 3.8, w: 11.7, h: 1.2, fontSize: 20, color: "D9DEEA", valign: "top" }, text: "サブタイトル" } },
  ],
});
pres.defineSlideMaster({
  title: "SECTION",
  background: { color: C.text2 },
  objects: [
    { placeholder: { options: { name: "title", type: "title", x: 0.8, y: 2.9, w: 11.7, h: 1.2, fontSize: 40, bold: true, color: C.background1, valign: "middle", align: "left" }, text: "章" } },
    { placeholder: { options: { name: "body", type: "body", x: 0.8, y: 4.1, w: 11.7, h: 0.8, fontSize: 18, color: "D9DEEA", valign: "top" }, text: "説明" } },
  ],
  slideNumber: { x: 12.3, y: 6.95, w: 0.6, h: 0.35, fontSize: 10, color: "D9DEEA", align: "right" },
});
pres.defineSlideMaster({
  title: "CONTENT",
  background: { color: C.background1 },
  margin: [0.5, 0.6, 0.6, 0.6],
  objects: [
    { placeholder: { options: { name: "title", type: "title", x: 0.6, y: 0.35, w: 12.1, h: 0.85, fontSize: 30, bold: true, color: C.text1, valign: "middle", align: "left" }, text: "タイトル" } },
    { text: { text: "カドソバ・アイカツ図鑑 システムのしくみ", options: { x: 0.6, y: 6.95, w: 8, h: 0.35, fontSize: 10, color: C.accent6 } } },
  ],
  slideNumber: { x: 12.3, y: 6.95, w: 0.6, h: 0.35, fontSize: 10, color: C.accent6, align: "right" },
});

// ---------- helpers ----------
function card(s, x, y, w, h, fill = C.background2, name = "card") {
  s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x, y, w, h, rectRadius: 0.12, fill: { color: fill }, line: { color: fill }, objectName: name });
}
function badge(s, x, y, d, label, color, size = 18) {
  s.addShape(pres.shapes.OVAL, { x, y, w: d, h: d, fill: { color }, line: { color }, objectName: "badge " + label });
  s.addText(label, { x, y, w: d, h: d, align: "center", valign: "middle", fontSize: size, bold: true, color: C.background1, margin: 0, isTextBox: true });
}
function txt(s, text, o) {
  s.addText(text, Object.assign({ isTextBox: true, fontSize: 14, color: C.text1, valign: "top", margin: 0 }, o));
}
function arrow(s, x1, y1, x2, y2, color = HEX.gray, width = 2) {
  s.addShape(pres.shapes.LINE, { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1) || 0.001, h: Math.abs(y2 - y1) || 0.001,
    flipH: x2 < x1, flipV: y2 < y1, line: { color, width, endArrowType: "triangle" }, objectName: "arrow" });
}
function content(title, section) {
  const s = pres.addSlide({ masterName: "CONTENT", sectionTitle: section });
  s.addText(title, { placeholder: "title" });
  return s;
}

// ---------- 1. 表紙 ----------
pres.addSection({ title: "はじめに" });
let s = pres.addSlide({ masterName: "TITLE", sectionTitle: "はじめに" });
s.addText("カドソバ・アイカツ図鑑\nシステムのしくみ", { placeholder: "title" });
s.addText("値段がどこから来て、どう計算され、どうやってサイトに出るのか（2026年11月16日時点）", { placeholder: "body" });
s.addNotes("カドソバ（kadosoba.com）と、その中にあるアイカツ図鑑（kadosoba.com/aikatsu）が、どう動いているかをまとめた資料です。専門用語はなるべく使わず、図で説明します。");

// ---------- 2. この資料でわかること ----------
s = content("この資料でわかること", "はじめに");
[
  ["1", "全体のしくみ", "値段のデータがどこから来て、\nどこに貯まり、どうやって\nサイトに出るのか", C.accent1],
  ["2", "毎日の動き", "毎晩ロボットが何をしていて、\n相場（値段）を\nどう決めているのか", C.accent2],
  ["3", "お金と無料枠", "どのサービスを無料で使い、\nどこが限界に近いのか。\nこれからどう直すのか", C.accent3],
].forEach(([n, h, b, col], i) => {
  const x = 0.6 + i * 4.1;
  card(s, x, 1.7, 3.8, 4.4);
  badge(s, x + 0.35, 2.05, 0.9, n, col, 28);
  txt(s, h, { x: x + 0.35, y: 3.2, w: 3.1, h: 0.6, fontSize: 22, bold: true });
  txt(s, b, { x: x + 0.35, y: 3.9, w: 3.1, h: 1.9, fontSize: 15, color: C.text1 });
});
s.addNotes("大きく3つです。しくみ、毎日の動き、お金と無料枠。");

// ---------- 3. 全体像 ----------
pres.addSection({ title: "全体のしくみ" });
s = content("全体像：データは左から右へ流れる", "全体のしくみ");
// sources
txt(s, "データの出どころ", { x: 0.6, y: 1.45, w: 2.6, h: 0.35, fontSize: 13, bold: true, color: C.accent6 });
[["Yahoo!フリマ", "出品と売れた値段"], ["カードショップ", "販売価格（参考）"], ["公式カードリスト", "カード名・画像"]].forEach(([h, b], i) => {
  const y = 1.85 + i * 1.22;
  card(s, 0.6, y, 2.6, 1.0, C.background2, "source " + h);
  txt(s, h, { x: 0.8, y: y + 0.18, w: 2.3, h: 0.4, fontSize: 16, bold: true });
  txt(s, b, { x: 0.8, y: y + 0.55, w: 2.3, h: 0.35, fontSize: 13, color: C.accent6 });
  arrow(s, 3.25, y + 0.5, 3.9, 3.0 + (i - 1) * 0.35);
});
// robot
card(s, 3.95, 2.1, 2.5, 2.3, C.text2, "github actions");
txt(s, "GitHub Actions", { x: 4.1, y: 2.3, w: 2.2, h: 0.4, fontSize: 16, bold: true, color: C.background1, align: "center" });
txt(s, "毎晩動くロボット\n集める・判定する\n相場を計算する", { x: 4.1, y: 2.8, w: 2.2, h: 1.4, fontSize: 14, color: "D9DEEA", align: "center" });
arrow(s, 6.5, 3.25, 7.05, 3.25, HEX.navy, 2.5);
// DB
s.addShape(pres.shapes.CAN, { x: 7.1, y: 2.1, w: 1.9, h: 2.3, fill: { color: C.accent4 }, line: { color: C.accent4 }, objectName: "neon db" });
txt(s, "Neon\n(DB)", { x: 7.1, y: 2.75, w: 1.9, h: 1.0, fontSize: 18, bold: true, color: C.background1, align: "center", valign: "middle" });
txt(s, "値段の記録・カード画像を\nすべてここに貯める", { x: 6.7, y: 4.55, w: 2.7, h: 0.7, fontSize: 12, color: C.accent6, align: "center" });
arrow(s, 9.05, 3.25, 9.6, 3.25, HEX.navy, 2.5);
// vercel
card(s, 9.65, 2.1, 1.75, 2.3, C.accent1, "vercel");
txt(s, "Vercel", { x: 9.7, y: 2.3, w: 1.65, h: 0.4, fontSize: 16, bold: true, color: C.background1, align: "center" });
txt(s, "サイトを\n作って\n配る", { x: 9.7, y: 2.8, w: 1.65, h: 1.4, fontSize: 14, color: C.background1, align: "center" });
arrow(s, 11.45, 3.25, 11.85, 3.25, HEX.red, 2.5);
// visitor
card(s, 11.9, 2.1, 0.95, 2.3, C.background2, "visitor");
txt(s, "見に\n来た人", { x: 11.9, y: 2.6, w: 0.95, h: 1.2, fontSize: 14, bold: true, align: "center", valign: "middle" });
// bottom message
card(s, 0.6, 5.65, 12.25, 1.0, "FDECE7", "key message");
txt(s, "ポイント：見に来た人が開いてもDBにはつながない。毎晩作った「作り置き」を配るだけ", { x: 0.9, y: 5.8, w: 11.7, h: 0.7, fontSize: 16, bold: true, valign: "middle" });
s.addNotes("左から右へ。データの出どころ→毎晩のロボット（GitHub Actions）→DB（Neon）→サイト（Vercel）→見に来た人。見に来た人のアクセスでDBが起きないようにしているのが大事な点です。");

// ---------- 4. 道具と役割 ----------
s = content("使っている4つのサービス", "全体のしくみ");
[
  ["G", "GitHub", "プログラムの置き場所。\nActions で毎晩のロボットを動かす", "Actions：月2,000分まで無料", C.accent2],
  ["N", "Neon", "データベース（DB）。\n値段の記録とカード画像を保存", "無料プラン", C.accent4],
  ["V", "Vercel", "サイトを作って、見に来た人に\nページと画像を配る", "サーバーの計算：月4時間まで無料", C.accent1],
  ["D", "kadosoba.com", "サイトの住所（ドメイン）。\nアイカツは /aikatsu の下", "ドメイン代のみ", C.accent5],
].forEach(([b, h, d, f, col], i) => {
  const x = 0.6 + (i % 2) * 6.2, y = 1.55 + Math.floor(i / 2) * 2.6;
  card(s, x, y, 5.95, 2.3);
  badge(s, x + 0.3, y + 0.3, 0.8, b, col, 22);
  txt(s, h, { x: x + 1.35, y: y + 0.32, w: 4.4, h: 0.5, fontSize: 20, bold: true });
  txt(s, d, { x: x + 1.35, y: y + 0.85, w: 4.4, h: 0.8, fontSize: 14 });
  txt(s, f, { x: x + 1.35, y: y + 1.7, w: 4.4, h: 0.4, fontSize: 13, bold: true, color: col === C.accent5 ? C.text1 : col });
});
s.addNotes("どれも無料プランで動かしています。お金がかかっているのはドメイン代だけです。");

// ---------- 5. kadosoba.com/aikatsu ----------
s = content("2つのサイトを、1つの住所で出している", "全体のしくみ");
card(s, 0.6, 2.6, 2.4, 1.6, C.background2, "visitor");
txt(s, "見に来た人", { x: 0.6, y: 3.15, w: 2.4, h: 0.5, fontSize: 18, bold: true, align: "center" });
card(s, 3.9, 2.3, 3.0, 2.2, C.text2, "kadosoba entrance");
txt(s, "kadosoba.com", { x: 3.9, y: 2.55, w: 3.0, h: 0.5, fontSize: 18, bold: true, color: C.background1, align: "center" });
txt(s, "入口（カドソバのVercel）\n住所を見て振り分ける", { x: 3.9, y: 3.15, w: 3.0, h: 1.0, fontSize: 13, color: "D9DEEA", align: "center" });
arrow(s, 3.05, 3.4, 3.85, 3.4, HEX.navy, 2.5);
card(s, 8.1, 1.5, 4.75, 1.8, C.accent1, "kadosoba site");
txt(s, "カドソバ（鬼滅の刃）", { x: 8.35, y: 1.7, w: 4.3, h: 0.5, fontSize: 18, bold: true, color: C.background1 });
txt(s, "kadosoba.com/…\nプロジェクト：nichirin-market", { x: 8.35, y: 2.25, w: 4.3, h: 0.9, fontSize: 13, color: C.background1 });
card(s, 8.1, 3.75, 4.75, 1.8, C.accent3, "aikatsu site");
txt(s, "アイカツ図鑑", { x: 8.35, y: 3.95, w: 4.3, h: 0.5, fontSize: 18, bold: true, color: C.background1 });
txt(s, "kadosoba.com/aikatsu/…\n中身は aikatsu-market.vercel.app", { x: 8.35, y: 4.5, w: 4.3, h: 0.9, fontSize: 13, color: C.background1 });
arrow(s, 6.95, 3.0, 8.05, 2.4, HEX.red, 2.5);
arrow(s, 6.95, 3.8, 8.05, 4.65, HEX.pink, 2.5);
txt(s, "/aikatsu で始まるものだけ、アイカツ側へ中継する。見た人には同じサイトに見える", { x: 0.6, y: 6.0, w: 12.2, h: 0.5, fontSize: 15, color: C.text1 });
s.addNotes("実体は別々の2つのサイト（別プロジェクト）ですが、kadosoba.com の入口で /aikatsu から始まる住所だけアイカツへ中継しています。そのためアイカツへのアクセスは入口とアイカツ側の両方を通ります。");

// ---------- 6. 違い ----------
s = content("カドソバとアイカツの違い", "全体のしくみ");
const rows = [
  ["", "カドソバ", "アイカツ図鑑"],
  ["扱うカード", "鬼滅の刃 日輪バトルスラッシュ", "アイカツ！アンコール（1弾・プロモ）"],
  ["フリマ相場を出すカード", "全カード", "ER・PR（レアなカード）だけ"],
  ["それ以外のカード", "—", "ショップの販売価格（参考）"],
  ["毎晩の更新", "22:40ごろ", "1:13ごろ（相場）・1:23ごろ（ショップ）"],
  ["GitHubのリポジトリ", "公開", "非公開（11/16〜）"],
];
s.addTable(rows.map((r, ri) => r.map((c, ci) => ({
  text: c,
  options: {
    bold: ri === 0 || ci === 0, fontSize: 15,
    color: ri === 0 && ci > 0 ? C.background1 : C.text1,
    fill: { color: ri === 0 ? (ci === 1 ? C.accent1 : ci === 2 ? C.accent3 : C.background1) : (ri % 2 ? C.background2 : C.background1) },
    valign: "middle", margin: [0.08, 0.15, 0.08, 0.15],
  },
}))), { x: 0.6, y: 1.6, w: 12.1, colW: [3.3, 3.6, 5.2], rowH: 0.62, border: { type: "solid", pt: 0.75, color: HEX.grid } });
txt(s, "画面の作り・しくみは同じ。カドソバを変えたら、アイカツにも同じ変更を入れる決まり", { x: 0.6, y: 5.85, w: 12.1, h: 0.5, fontSize: 15, bold: true });
s.addNotes("中身のしくみは同じで、色やデータの形が違います。");

// ---------- 7. 毎晩の流れ ----------
pres.addSection({ title: "毎日の動き" });
s = content("毎晩の流れ：ロボットが6つの作業を順番にこなす", "毎日の動き");
const steps = [
  ["集", "出品を集める", "Yahoo!フリマで、\nカードごとの出品を\n見て回る"],
  ["判", "判定する", "まとめ売りなどを\n外し、使える\n出品だけ残す"],
  ["算", "相場を出す", "残った出品の\n値段から\nその日の相場を計算"],
  ["店", "ショップ価格", "カードショップの\n販売価格を\n参考として記録"],
  ["蔵", "DBに保存", "全部を Neon に\n書き込む。\n過去の分も残る"],
  ["作", "ページを作る", "サイトのページを\n新しい値段で\n作り直させる"],
];
steps.forEach(([b, h, d], i) => {
  const x = 0.6 + i * 2.06;
  card(s, x, 1.75, 1.86, 3.5);
  badge(s, x + 0.48, 2.0, 0.9, b, i === 5 ? C.accent1 : C.accent2, 24);
  txt(s, h, { x: x + 0.1, y: 3.05, w: 1.66, h: 0.45, fontSize: 16, bold: true, align: "center" });
  txt(s, d, { x: x + 0.1, y: 3.6, w: 1.66, h: 1.6, fontSize: 12.5, align: "center", color: C.text1 });
  if (i < 5) arrow(s, x + 1.88, 3.6, x + 2.04, 3.6, HEX.gray, 2);
});
card(s, 0.6, 5.75, 12.1, 0.9, C.background2, "note");
txt(s, "全部 GitHub の上で動くので、会社や家のパソコンは使わない。1回あたり カドソバ 約20分・アイカツ 約5分", { x: 0.9, y: 5.85, w: 11.6, h: 0.7, fontSize: 15, valign: "middle" });
s.addNotes("毎晩、GitHub Actions のロボットがこの順で作業します。最後のページ作りが、あとで出てくる Vercel の計算時間に関係します。");

// ---------- 8. 相場の決め方 ----------
s = content("相場の決め方：あやしい出品は「どちらにも入れない」", "毎日の動き");
// funnel
[["集めた出品（その日の全部）", 11.0, C.accent6], ["判定ルールで外す", 8.6, C.accent2], ["採用された出品だけ", 6.2, C.accent4]].forEach(([t, w, col], i) => {
  const x = 0.6 + (11.0 - w) / 2 * 0.55, y = 1.6 + i * 1.05;
  s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x, y, w: w * 0.55 + 1.2, h: 0.85, rectRadius: 0.1, fill: { color: col }, line: { color: col }, objectName: "funnel " + i });
  txt(s, t, { x, y, w: w * 0.55 + 1.2, h: 0.85, fontSize: 16, bold: true, color: C.background1, align: "center", valign: "middle" });
});
arrow(s, 4.0, 4.75, 4.0, 5.15, HEX.green, 2.5);
card(s, 2.4, 5.2, 3.2, 1.2, "E3F4EC", "result");
txt(s, "その日の相場", { x: 2.4, y: 5.35, w: 3.2, h: 0.45, fontSize: 18, bold: true, align: "center", color: C.accent4 });
txt(s, "（真ん中あたりの値段）", { x: 2.4, y: 5.85, w: 3.2, h: 0.4, fontSize: 13, align: "center" });
// right: rules
card(s, 7.8, 1.6, 4.9, 4.8);
txt(s, "外すものの例", { x: 8.1, y: 1.8, w: 4.4, h: 0.45, fontSize: 18, bold: true });
s.addText([
  { text: "まとめ売り・セット売り", options: { bullet: true, breakLine: true } },
  { text: "名前が似ている別のカード", options: { bullet: true, breakLine: true } },
  { text: "傷あり・状態が悪いもの", options: { bullet: true, breakLine: true } },
  { text: "相場から極端に外れた値段", options: { bullet: true } },
], { x: 8.1, y: 2.35, w: 4.4, h: 1.9, fontSize: 15, color: C.text1, paraSpaceAfter: 6, isTextBox: true, margin: 0 });
txt(s, "決まり", { x: 8.1, y: 4.35, w: 4.4, h: 0.4, fontSize: 16, bold: true, color: C.accent1 });
txt(s, "件数より正しさを優先。ルールを変えるときは、先に「何件変わるか数えるだけ」の試運転をしてから本番", { x: 8.1, y: 4.8, w: 4.4, h: 1.4, fontSize: 14 });
s.addNotes("判断がつかない出品は、採用にも除外にも入れません。ルールを変えるときは dry-run（数えるだけ）で影響を見てから本番に流します。");

// ---------- 9. ページを開いたとき ----------
s = content("見に来た人がページを開くと、作り置きを返すだけ", "毎日の動き");
const lane = (y, label, parts, col) => {
  txt(s, label, { x: 0.6, y: y + 0.25, w: 1.9, h: 0.6, fontSize: 15, bold: true, color: col });
  parts.forEach(([t, fill, fc], i) => {
    const x = 2.6 + i * 3.45;
    card(s, x, y, 3.0, 1.1, fill, "lane " + t);
    txt(s, t, { x: x + 0.1, y, w: 2.8, h: 1.1, fontSize: 14, bold: true, align: "center", valign: "middle", color: fc });
    if (i < parts.length - 1) arrow(s, x + 3.03, y + 0.55, x + 3.42, y + 0.55, HEX.gray, 2);
  });
};
lane(1.55, "ページ", [["kadosoba.com に\nアクセス", C.background2, C.text1], ["作り置きの\nページを探す", C.background2, C.text1], ["そのまま返す\n（DBは起きない）", "E3F4EC", C.text1]], C.text1);
lane(3.05, "カード画像", [["画像をたのむ", C.background2, C.text1], ["初めての画像だけ\nDBから取り出す", "FFF3DC", C.text1], ["30日間は\n作り置きを返す", "E3F4EC", C.text1]], C.text1);
lane(4.55, "AIロボット", [["名乗って来た\nAIの収集ロボット", C.background2, C.text1], ["入口で\n見分ける", C.background2, C.text1], ["お断り（403）\nページは見せない", "FDECE7", C.text1]], C.accent1);
txt(s, "公式サイトの画像サーバーには、見に来た人を行かせない（画像は自前のDBから配る）", { x: 0.6, y: 6.05, w: 12.1, h: 0.5, fontSize: 14, color: C.accent6 });
s.addNotes("ページも画像も作り置きを配るので、見に来た人が増えてもDBへの負担はほとんど増えません。AIの収集ロボットは入口で止めています。");

// ---------- 10. Section ----------
pres.addSection({ title: "お金と無料枠" });
s = pres.addSlide({ masterName: "SECTION", sectionTitle: "お金と無料枠" });
s.addText("お金と無料枠", { placeholder: "title" });
s.addText("すべて無料プランで動かしている。どこが限界に近いのか", { placeholder: "body" });

// ---------- 11. 3つの無料枠 ----------
s = content("無料枠の使い具合（11月16日時点）", "お金と無料枠");
s.addChart(pres.charts.BAR, [{ name: "使った割合", labels: ["GitHub Actions（月2,000分）", "Vercel の計算（月4時間）"], values: [46, 88] }], {
  x: 0.6, y: 1.5, w: 7.4, h: 3.6, barDir: "bar",
  chartColors: [HEX.navy, HEX.red], invertedColors: [HEX.navy, HEX.red],
  valAxisMaxVal: 100, valAxisMinVal: 0, valAxisLabelFormatCode: "0\"%\"",
  showValue: true, dataLabelFormatCode: "0\"%\"", dataLabelPosition: "outEnd", dataLabelFontSize: 14, dataLabelColor: HEX.ink,
  catAxisLabelColor: HEX.ink, valAxisLabelColor: HEX.gray, catAxisLabelFontSize: 13, valAxisLabelFontSize: 11,
  catAxisLabelFontFace: "+mn-lt", valAxisLabelFontFace: "+mn-lt", dataLabelFontFace: "+mn-lt",
  valGridLine: { color: HEX.grid, size: 0.75 }, catGridLine: { style: "none" }, showLegend: false,
  showTitle: false, catAxisOrientation: "maxMin",
});
card(s, 8.4, 1.5, 4.3, 1.6);
txt(s, "GitHub Actions", { x: 8.7, y: 1.65, w: 3.8, h: 0.4, fontSize: 15, bold: true, color: C.accent2 });
txt(s, "918分 / 2,000分\n月末の見込み 約1,700分", { x: 8.7, y: 2.1, w: 3.8, h: 0.9, fontSize: 15 });
card(s, 8.4, 3.35, 4.3, 1.75, "FDECE7");
txt(s, "Vercel の計算時間", { x: 8.7, y: 3.5, w: 3.8, h: 0.4, fontSize: 15, bold: true, color: C.accent1 });
txt(s, "約3.5時間 / 4時間\nもうすぐ限度（1か月ごとに0に戻る）", { x: 8.7, y: 3.95, w: 3.8, h: 1.0, fontSize: 15 });
card(s, 0.6, 5.45, 12.1, 1.15, C.background2, "note");
txt(s, "どれも超えてもお金はかからない（支払いの上限を0円にしてある）。その代わり、超えたものが月の区切りまで止まる", { x: 0.9, y: 5.55, w: 11.6, h: 0.95, fontSize: 15, bold: true, valign: "middle" });
s.addNotes("Actions は余裕があります。Vercel の計算時間が限度に近づいています。Actions の数字は GitHub の記録から数えたもの、Vercel は管理画面のグラフから読んだおおよその値です。");

// ---------- 12. Vercelを何が使ったか ----------
s = content("Vercel の計算時間を使っていたもの", "お金と無料枠");
s.addChart(pres.charts.DOUGHNUT, [{ name: "割合", labels: ["カドソバ", "アイカツ"], values: [74, 26] }], {
  x: 0.6, y: 1.5, w: 4.6, h: 4.2, holeSize: 55, chartColors: [HEX.red, HEX.pink],
  showPercent: true, showValue: false, showLabel: false, dataLabelColor: "FFFFFF", dataLabelFontSize: 14, dataLabelFontFace: "+mn-lt",
  showLegend: true, legendPos: "b", legendFontSize: 13, legendFontFace: "+mn-lt", legendColor: HEX.ink, showTitle: false,
});
[
  ["1", "ページを開くたびに動く「見張り」", "AIロボットを見分ける処理が、カード画像1枚ごとにも動いていた（1ページで数十回）。11/16 にページだけに絞った", C.accent1],
  ["2", "毎晩のページの作り直し", "毎晩 約265ページを、サイトが動いている最中に作り直している。カードが増えるほど重くなる", C.accent5],
  ["3", "作業日の作り直し", "調べもの用のロボットを手で動かすたびに、全ページを作り直していた。作業した日は1日15〜20分に", C.accent2],
].forEach(([n, h, d, col], i) => {
  const y = 1.5 + i * 1.45;
  badge(s, 5.7, y + 0.05, 0.6, n, col, 16);
  txt(s, h, { x: 6.5, y, w: 6.2, h: 0.45, fontSize: 17, bold: true });
  txt(s, d, { x: 6.5, y: y + 0.5, w: 6.2, h: 0.85, fontSize: 13.5 });
});
s.addNotes("割合は Vercel の管理画面の数字です。原因は作りから見た見立てで、管理画面の「タイプ」タブで確かめられます。");

// ---------- 13. 超えたらどうなる ----------
s = content("枠を超えたら何が起きるか", "お金と無料枠");
const t2 = [
  ["超えたもの", "止まるもの", "止まらないもの"],
  ["GitHub Actions", "毎晩の値段の記録", "サイトの表示（前日までの値段で出る）"],
  ["Vercel の計算時間", "サイトの表示（一時停止）", "毎晩の値段の記録（DBには貯まり続ける）"],
  ["お金", "かからない", "支払い上限を0円にしてある"],
];
s.addTable(t2.map((r, ri) => r.map((c, ci) => ({ text: c, options: {
  bold: ri === 0 || ci === 0, fontSize: 15, color: ri === 0 ? C.background1 : C.text1,
  fill: { color: ri === 0 ? C.text2 : (ci === 1 && ri < 3 ? "FDECE7" : ci === 2 ? "E3F4EC" : C.background2) },
  valign: "middle", margin: [0.1, 0.15, 0.1, 0.15],
} }))), { x: 0.6, y: 1.6, w: 12.1, colW: [3.2, 3.9, 5.0], rowH: 0.8, border: { type: "solid", pt: 0.75, color: "FFFFFF" } });
txt(s, "どちらも、次の月の区切りで0に戻れば元どおり動き出す。データが消えることはない", { x: 0.6, y: 5.6, w: 12.1, h: 0.6, fontSize: 16, bold: true });
s.addNotes("記録とサイトの表示が別々の場所で動いているので、片方が止まっても、もう片方は動き続けます。");

// ---------- 14. これから ----------
s = content("これからの直し方：カードが増えても無料のまま", "お金と無料枠");
card(s, 0.6, 1.5, 5.6, 4.3);
txt(s, "いま", { x: 0.9, y: 1.7, w: 5.0, h: 0.5, fontSize: 20, bold: true, color: C.accent6 });
s.addText([
  { text: "毎晩、サイトが動いている最中に全ページを作り直す（計算時間を使う）", options: { bullet: true, breakLine: true } },
  { text: "手で動かす調べものでも、毎回全ページを作り直す", options: { bullet: true, breakLine: true } },
  { text: "AIロボットの見分けをサイトの中でやる", options: { bullet: true } },
], { x: 0.9, y: 2.3, w: 5.0, h: 3.2, fontSize: 15, color: C.text1, paraSpaceAfter: 10, isTextBox: true, margin: 0 });
s.addShape(pres.shapes.RIGHT_ARROW, { x: 6.35, y: 3.25, w: 0.65, h: 0.8, fill: { color: C.accent1 }, line: { color: C.accent1 }, objectName: "arrow big" });
card(s, 7.15, 1.5, 5.55, 4.3, "E3F4EC");
txt(s, "これから", { x: 7.45, y: 1.7, w: 5.0, h: 0.5, fontSize: 20, bold: true, color: C.accent4 });
s.addText([
  { text: "毎晩の更新のあと、サイトを「組み立て直し」して全ページを作る（組み立ては計算時間の枠を使わない）", options: { bullet: true, breakLine: true } },
  { text: "作り直しは毎晩の1回だけにまとめる", options: { bullet: true, breakLine: true } },
  { text: "AIロボットは Vercel の入口の機能（無料）で止める", options: { bullet: true } },
], { x: 7.45, y: 2.3, w: 4.95, h: 3.2, fontSize: 15, color: C.text1, paraSpaceAfter: 10, isTextBox: true, margin: 0 });
txt(s, "カードが2倍でも組み立てが数十秒のびるだけ。有料プラン（月20ドル）は当面いらない", { x: 0.6, y: 6.0, w: 12.1, h: 0.6, fontSize: 15, bold: true });
s.addNotes("計算時間の枠に効くのは「サイトが動いている最中の計算」だけです。ページ作りを組み立て（ビルド）の中に移せば、カードの枚数と無料枠が切り離されます。");

// ---------- 15. 守っているルール ----------
s = content("守っているルール", "お金と無料枠");
[
  ["礼", "相手のサイトに迷惑をかけない", "Yahoo!フリマが禁止している検索はしない。利用規約を確かめていないお店には自動で行かない"],
  ["画", "画像は自前で配る", "公式の画像サーバーに、見に来た人を行かせない。カード画像はDBの中だけに置く"],
  ["鍵", "パスワードを書かない", "DBのパスワードなどは GitHub の Secrets（鍵付きの置き場）にだけ置く"],
  ["記", "変えたら必ず記録する", "コードの変更も、DBに何をしたかも、変更の記録（changelog）に残す"],
].forEach(([b, h, d], i) => {
  const x = 0.6 + (i % 2) * 6.2, y = 1.55 + Math.floor(i / 2) * 2.55;
  card(s, x, y, 5.95, 2.25);
  badge(s, x + 0.3, y + 0.35, 0.8, b, C.accent2, 22);
  txt(s, h, { x: x + 1.35, y: y + 0.35, w: 4.4, h: 0.5, fontSize: 18, bold: true });
  txt(s, d, { x: x + 1.35, y: y + 0.95, w: 4.4, h: 1.15, fontSize: 14 });
});

// ---------- 16. まとめ ----------
s = pres.addSlide({ masterName: "SECTION", sectionTitle: "お金と無料枠" });
s.addText("まとめ", { placeholder: "title" });
s.addText("毎晩ロボットが値段を集めてDBに貯め、サイトは作り置きを配る。\n限界に近いのは Vercel の計算時間。ページ作りを「組み立て」に移して、無料のまま続ける。", { placeholder: "body" });

(async () => {
  await pres.writeFile({ fileName: "system-overview.pptx" });
  await applyTheme("system-overview.pptx", THEME);
  console.log("written");
})();
