// Xの自動投稿で使う「ログイン済みの状態」を、自分のPCで1回だけ作る。
//
// GitHub Actions側にID・パスワードを渡さず、ログイン済みのCookieだけを
// 渡す形にするための準備スクリプト。パスワード自体は一切保存しない。
//
// 使い方（このPCで1回だけ）:
//   cd frontend
//   npm i --no-save playwright@1.49.1
//   npx playwright install chromium
//   node scripts/capture-x-login.mjs
//
// ブラウザが開くので、普段どおりXにログインする（2段階認証もそのまま自分で）。
// ログインできたら、このターミナルに戻って Enter を押す。
// 同じフォルダに x-state.json ができるので、中身をまるごとコピーして
// GitHub の Secrets に X_STORAGE_STATE という名前で貼り付ける
// （リポジトリの Settings > Secrets and variables > Actions > New repository secret）。
//
// 貼り付けたら、この x-state.json はPCから消してよい（Cookie＝ログイン情報そのものなので、
// 残しておく必要は無い。むしろ残さない方が安全）。

import { chromium } from "playwright";
import readline from "node:readline/promises";

const OUT = "x-state.json";

const browser = await chromium.launch({ headless: false });
const context = await browser.newContext();
const page = await context.newPage();
await page.goto("https://x.com/login");

console.log("");
console.log("ブラウザでXにログインしてください（2段階認証もそのまま）。");
console.log("ログインできたら、このターミナルに戻って Enter を押してください。");
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
await rl.question("");
rl.close();

await context.storageState({ path: OUT });
await browser.close();

console.log(`保存しました: ${OUT}`);
console.log("中身をコピーして、GitHub Secrets の X_STORAGE_STATE に貼り付けてください。");
