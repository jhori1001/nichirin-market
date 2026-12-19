// 毎朝7時までに必ずサイトの相場が新しくなるようにする「時計役」（Cloudflare Workers、無料プラン）。2026-12-19〜。
//
// GitHub Actions の決まった時刻の実行（schedule）は数時間〜半日遅れることがあるため、
// 決まった時刻にここから GitHub に「いま動かして」（workflow_dispatch）と頼む。手動の実行は待たされない。
//
//   3:03（18:03 UTC） 相場集めを動かす: カドソバの日次更新・アイカツの相場・アイカツのショップ価格
//                     （その夜にもう動いた／動いている分は頼まない。二重に集めない）
//                     アイカツは集め終わると自分で書き出し（build-static）を呼ぶ。カドソバは日次更新の最後に公開を呼ぶ
//   6:15（21:15 UTC） 公開（deploy-cloudflare）を動かす。6:20ごろにサイトに出る
//   6:40（21:40 UTC） 6:10 より後の公開が成功していなければ、もう一度動かす
//
// Cloudflare の設定（ダッシュボード → Workers & Pages → この Worker）:
//   - 変数とシークレット: GH_TOKEN（シークレット）= GitHub の fine-grained トークン
//     （対象: jhori1001/nichirin-market と jhori1001/aikatsu-market、権限: Actions = Read and write）
//   - トリガー → Cron: 「3 18 * * *」「15 21 * * *」「40 21 * * *」
// 手順は nichirin-market の docs/09_clock.md。
const OWNER = "jhori1001";
const API = "https://api.github.com";

function gh(env, path, init = {}) {
  return fetch(API + path, {
    ...init,
    headers: {
      Authorization: `Bearer ${env.GH_TOKEN}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "kadosoba-clock",
      ...(init.headers || {}),
    },
  });
}

async function dispatch(env, repo, file, ref, inputs) {
  const res = await gh(env, `/repos/${OWNER}/${repo}/actions/workflows/${file}/dispatches`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(inputs ? { ref, inputs } : { ref }),
  });
  console.log(`dispatch ${repo}/${file}: ${res.status}`);
  if (res.status !== 204) console.log(await res.text());
  return res.status === 204;
}

/** since（Date）より後に作られた実行のうち、成功したもの・まだ動いているものがあるか */
async function hasRun(env, repo, file, since, { successOnly = false } = {}) {
  const q = since.toISOString().slice(0, 19) + "Z";
  const res = await gh(env, `/repos/${OWNER}/${repo}/actions/workflows/${file}/runs?per_page=30&created=%3E${q}`);
  if (!res.ok) {
    console.log(`runs ${repo}/${file}: ${res.status}`);
    return false; // 分からないときは「無い」とみなして頼む（集めそこねるより二重のほうがまし）
  }
  const runs = (await res.json()).workflow_runs || [];
  return runs.some((r) => r.conclusion === "success" || (!successOnly && r.status !== "completed"));
}

const JOBS = [
  // [リポジトリ, ワークフロー, 枝, 入力]
  ["nichirin-market", "daily-update.yml", "master", null],
  ["aikatsu-market", "fetch-shop-prices.yml", "main", { dry_run: "false" }],
  ["aikatsu-market", "track-prices.yml", "main", { dry_run: "false" }],
];

async function collect(env) {
  // その夜（6時間前＝21時ごろより後）にもう動いた分は頼まない
  const since = new Date(Date.now() - 6 * 3600 * 1000);
  for (const [repo, file, ref, inputs] of JOBS) {
    if (await hasRun(env, repo, file, since)) {
      console.log(`skip ${repo}/${file}（今夜もう動いている）`);
      continue;
    }
    await dispatch(env, repo, file, ref, inputs);
  }
}

async function publish(env) {
  await dispatch(env, "nichirin-market", "deploy-cloudflare.yml", "master", null);
}

async function publishIfMissing(env) {
  // 6:10（21:10 UTC）より後に作られた公開が成功していなければ、もう一度
  const since = new Date(Date.now() - 30 * 60 * 1000);
  if (await hasRun(env, "nichirin-market", "deploy-cloudflare.yml", since, { successOnly: false })) {
    console.log("公開は動いた／動いている");
    return;
  }
  await publish(env);
}

export default {
  async scheduled(event, env, ctx) {
    if (!env.GH_TOKEN) {
      console.log("GH_TOKEN がありません");
      return;
    }
    if (event.cron === "3 18 * * *") ctx.waitUntil(collect(env));
    else if (event.cron === "15 21 * * *") ctx.waitUntil(publish(env));
    else if (event.cron === "40 21 * * *") ctx.waitUntil(publishIfMissing(env));
    else console.log(`知らない時刻: ${event.cron}`);
  },
  // ブラウザで開いても何も動かさない（だれでも開けるので）
  async fetch() {
    return new Response("kadosoba clock: ok\n", { headers: { "content-type": "text/plain; charset=utf-8" } });
  },
};
