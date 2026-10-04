// 管理画面の「除外」ボタンで落ちる件を、本物のDBにつないだサーバーで再現して
// 実際のスタックトレースを取るための使い捨てスクリプト。
// 原因が分かったら削除してよい。
const { chromium } = require("playwright");

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();

  page.on("console", (msg) => console.log(`[console:${msg.type()}] ${msg.text()}`));
  page.on("pageerror", (err) => console.log(`[pageerror] ${err.stack || err.message}`));
  page.on("requestfailed", (req) =>
    console.log(`[requestfailed] ${req.method()} ${req.url()} ${req.failure()?.errorText}`),
  );
  page.on("response", async (res) => {
    if (res.request().method() === "POST") {
      let body = "";
      try {
        body = (await res.text()).slice(0, 2000);
      } catch {
        body = "(本文を取得できず)";
      }
      console.log(`[response] POST ${res.url()} -> ${res.status()}`);
      console.log(`[response body] ${body}`);
    }
  });

  await page.goto("http://127.0.0.1:3000/admin/review", { waitUntil: "networkidle" });

  const excludeButtons = page.getByRole("button", { name: "取り違えなので除外" });
  const count = await excludeButtons.count();
  console.log(`[info] 除外ボタンの数: ${count}`);
  if (count === 0) {
    console.log("[info] レビュー待ちが無いので再現できません");
    await browser.close();
    return;
  }

  // 本番のデータを書き換えないよう、送信前に id を実在しない 0 に差し替える。
  // サーバーアクション自体の動き（SQL実行・revalidatePath）は id の値に関わらず同じなので、
  // これで再現性は保ったまま安全に試せる。
  await page.evaluate(() => {
    const forms = Array.from(document.querySelectorAll("form"));
    const excludeForm = forms.find((f) =>
      f.querySelector('button[type="submit"]')?.textContent?.includes("取り違えなので除外"),
    );
    const idInput = excludeForm?.querySelector('input[name="id"]');
    if (idInput) idInput.value = "0";
  });

  await excludeButtons.first().click();
  await page.waitForTimeout(3000);

  console.log(`[info] クリック後のタイトル: ${await page.title()}`);
  console.log(`[info] クリック後の本文冒頭: ${(await page.textContent("body"))?.slice(0, 300)}`);

  await browser.close();
})().catch((err) => {
  console.log(`[fatal] ${err.stack || err.message}`);
  process.exit(1);
});
