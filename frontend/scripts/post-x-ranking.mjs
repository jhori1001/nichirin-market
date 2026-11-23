// 総合ランキング上位5件（前日比つき）をXに投稿する。
//
// 数字はサイト自身の /api/x-ranking を読むだけで、ここでは作り直さない
// （effectivePrice・前日比の基準をここに複製すると、サイトの表示と
// 静かにズレたときに気づけなくなる）。
//
// Xへの投稿はAPIキーではなく、ログイン済みセッション（Cookie）を使った
// ブラウザ自動操作で行う。X_STORAGE_STATE（Playwrightのstorage state、
// scripts/capture-x-login.mjs で作る）を使って、ログイン操作そのものは
// しない（ログインフォームの自動操作がもっともBot判定されやすいため）。
//
//   node scripts/post-x-ranking.mjs             # 投稿文の確認とログイン確認だけ
//   node scripts/post-x-ranking.mjs --apply      # 実際に投稿する
//
// 環境変数:
//   X_STORAGE_STATE  Playwrightのstorage state（JSON文字列）
//   SITE_URL         既定 https://kadosoba.com

import { chromium } from "playwright";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const APPLY = process.argv.includes("--apply");
const SITE_URL = process.env.SITE_URL || "https://kadosoba.com";
// Xの文字数カウント（twitter-text）の簡易近似。全角2・半角1として見積もる。
// 実際の上限(280)より手前で止め、安全側に余裕を持たせる
const MAX_WEIGHT = 260;

function weightedLen(text) {
  let total = 0;
  for (const ch of text) total += /[\x00-\x7f]/.test(ch) ? 1 : 2;
  return total;
}

function formatLine(rank, item) {
  const name = item.name || "（名称未入力）";
  const price = `${item.price.toLocaleString("ja-JP")}円`;
  const amount = item.diff_amount;
  const diff =
    amount == null ? "ー" : `${amount >= 0 ? "+" : ""}${amount.toLocaleString("ja-JP")}`;
  return `${rank} ${name} ${price}(${diff})`;
}

function buildTweet(data) {
  const lines = [`バトスラ 相場ランキング ${data.date}`, ""];
  data.items.forEach((item, i) => lines.push(formatLine(i + 1, item)));
  lines.push("", `${SITE_URL}/ranking`, "#鬼滅の刃 #バトスラ");
  let text = lines.join("\n");

  if (weightedLen(text) > MAX_WEIGHT) {
    console.warn(`投稿文が長すぎる（見積り${weightedLen(text)}）。ハッシュタグを削って詰める`);
    lines.pop();
    text = lines.join("\n");
  }
  return text;
}

async function main() {
  const stateJson = process.env.X_STORAGE_STATE;
  if (!stateJson) {
    console.error("X_STORAGE_STATE が未設定です（capture-x-login.mjs で作った中身を渡す）");
    process.exit(1);
  }

  const res = await fetch(`${SITE_URL}/api/x-ranking.json`, { cache: "no-store" });
  if (!res.ok) {
    console.error(`/api/x-ranking の取得に失敗: ${res.status} ${await res.text()}`);
    process.exit(1);
  }
  const data = await res.json();
  // 静的書き出し（2026-11-23〜）の /api/x-ranking.json は上位20件。投稿は上位5件
  data.items = (data.items ?? []).slice(0, 5);
  if (!data.items || data.items.length === 0) {
    console.warn("ランキングが空です。投稿を見送ります");
    return;
  }

  const text = buildTweet(data);
  console.log(`投稿文（見積り文字重み ${weightedLen(text)}）:\n${text}\n`);

  const statePath = path.join(os.tmpdir(), "x-state.json");
  fs.writeFileSync(statePath, stateJson, "utf-8");

  const browser = await chromium.launch();
  const context = await browser.newContext({ storageState: statePath });
  const page = await context.newPage();

  await page.goto("https://x.com/home", { waitUntil: "domcontentloaded" });
  if (page.url().includes("/login") || page.url().includes("/i/flow/login")) {
    console.error(
      "ログインセッションが切れています。capture-x-login.mjs をもう一度実行して、" +
        "X_STORAGE_STATE を更新してください",
    );
    await browser.close();
    process.exit(1);
  }
  console.log("ログイン状態を確認しました");

  if (!APPLY) {
    console.log("（確認だけ。--apply を付けると実際に投稿する）");
    await browser.close();
    return;
  }

  await page.goto("https://x.com/compose/post", { waitUntil: "domcontentloaded" });
  const box = page.locator('[data-testid="tweetTextarea_0"]');
  await box.waitFor({ timeout: 20000 });
  await box.click();
  await box.fill(text);

  const postButton = page.locator('[data-testid="tweetButtonInline"], [data-testid="tweetButton"]').first();
  await postButton.waitFor({ timeout: 10000 });
  await postButton.click();
  await page.waitForTimeout(3000);

  console.log("投稿しました（Xの画面上で実際に反映されたか、念のため確認してください）");
  await browser.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
