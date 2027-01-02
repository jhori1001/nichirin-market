// アイカツのアルバムの保存（LINE ログイン + D1）。Cloudflare Pages Functions。2027-01-01〜
// 動くのは kadosoba.com/aikatsu/api/〜 だけ。ほかのページは今までどおり作り置きのファイル。
//
//   GET  /login?to=/album  LINE のログイン画面へ
//   GET  /callback         LINE から戻ってくる所
//   POST /confirm          別の画面で始めたログインを、戻ってきた画面で「はい」と認める
//   POST /claim            始めた画面が、認められたログインを受け取る
//   GET  /me               ログインしているか {ready, user}
//   POST /album            アルバムを合わせる（送った分と保存済みの分を、カードごとに新しいほうで合わせて返す）
//   POST /post             ひとことポスト（だれでも。ログインしていなくても送れる）
//   POST /click            予約・新商品の「お店を見る」を数える（商品・お店・日ごとの回数だけ）
//   GET  /popular          クリックの多い商品（直近30日）
//   POST /logout           この端末のログインをやめる
//   POST /delete           保存したデータを全部消す
//
// 要るもの: D1 の割り当て ALBUM_DB（wrangler.toml）、シークレット LINE_CHANNEL_ID・LINE_CHANNEL_SECRET。
// LINE には openid だけを頼む（名前・アイコン・メールは受け取らない）。手順は docs/10_album.md。
const BASE = "/aikatsu";
const SESSION = "ks_album";
const LOGIN = "ks_login";
const CONFIRM = "ks_confirm";
const LOGIN_MINUTES = 10;
const DAY = 86400000;
const SESSION_DAYS = 180;
const MAX_BODY = 100000;
const MAX_CARDS = 2000;
const POST_KINDS = ["wish", "bug", "card", "other"];
const MAX_POST = 500;
/** 1日に受け取る数。同じ回線（スマホの回線は大勢で共有している）と、全体 */
const POSTS_PER_LINE = 20;
const POSTS_PER_DAY = 500;
const ITEM = /^[a-z0-9][a-z0-9-]{1,59}$/;
const SHOPS = ["amazon", "rakuten", "official", "shop"];
/** 1日に数える行（商品×お店）の上限。でたらめな商品名で表がふくらまないように */
const CLICK_ROWS = 600;
const POPULAR_DAYS = 30;
const HASH = /^[A-Za-z0-9_-]{43}$/;
const CODE = /^[A-Za-z0-9_-]{1,32}$/;
/** アルバムの見た目（look）と、弾ごとの表紙（cover:e1 など。値はカードのコード、空なら「おまかせ」）。2027-01-03〜 */
const PREF = /^(look|cover:[a-z0-9-]{1,20})$/;
const PREF_VALUE = /^[A-Za-z0-9_-]{0,32}$/;
const MAX_PREFS = 60;
const enc = new TextEncoder();

const b64 = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const random = (n = 32) => b64(crypto.getRandomValues(new Uint8Array(n)));
const digest = async (s) => b64(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s))));

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers },
  });
}

function cookie(name, value, maxAge, path = BASE) {
  return `${name}=${value}; Path=${path}; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
}

function readCookie(request, name) {
  for (const part of (request.headers.get("Cookie") || "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return "";
}

/** 戻り先はアルバムの中だけ（よそのサイトへ飛ばされないように） */
const safePath = (p) => (/^\/album(\/[a-z0-9-]{1,20})?$/.test(p || "") ? p : "/album");

function redirect(location, cookies = []) {
  const h = new Headers({ Location: location, "Cache-Control": "no-store" });
  for (const c of cookies) h.append("Set-Cookie", c);
  return new Response(null, { status: 302, headers: h });
}

async function currentUser(request, env) {
  const token = readCookie(request, SESSION);
  if (!token) return null;
  const row = await env.ALBUM_DB.prepare("select user_id, expires_at from sessions where token_hash = ?")
    .bind(await digest(token)).first();
  return row && row.expires_at > Date.now() ? row : null;
}

/** ログインの印を作って、クッキーの文字列を返す */
async function startSession(env, user) {
  const token = random();
  const now = Date.now();
  await env.ALBUM_DB.batch([
    env.ALBUM_DB.prepare("insert into users (id, created_at, last_login_at) values (?1, ?2, ?2) on conflict(id) do update set last_login_at = ?2").bind(user, now),
    env.ALBUM_DB.prepare("insert into sessions (token_hash, user_id, expires_at) values (?, ?, ?)").bind(await digest(token), user, now + SESSION_DAYS * DAY),
    env.ALBUM_DB.prepare("delete from sessions where expires_at < ?").bind(now),
  ]);
  return cookie(SESSION, token, SESSION_DAYS * 86400);
}

async function login(request, env, url) {
  const state = random(), nonce = random(), verifier = random(48);
  const now = Date.now();
  const h = url.searchParams.get("h") || "";
  await env.ALBUM_DB.batch([
    env.ALBUM_DB.prepare("delete from logins where expires_at < ?").bind(now),
    env.ALBUM_DB.prepare("insert into logins (state, nonce, verifier, back, handoff, expires_at) values (?, ?, ?, ?, ?, ?)")
      .bind(state, nonce, verifier, safePath(url.searchParams.get("to")), HASH.test(h) ? h : "", now + LOGIN_MINUTES * 60000),
  ]);
  const q = new URLSearchParams({
    response_type: "code",
    client_id: env.LINE_CHANNEL_ID,
    redirect_uri: `${url.origin}${BASE}/api/callback`,
    state,
    nonce,
    scope: "openid",
    code_challenge: await digest(verifier),
    code_challenge_method: "S256",
  });
  return redirect(`${env.LINE_AUTH_BASE || "https://access.line.me"}/oauth2/v2.1/authorize?${q}`, [cookie(LOGIN, state, LOGIN_MINUTES * 60, `${BASE}/api`)]);
}

async function callback(request, env, url) {
  const state = url.searchParams.get("state") || "";
  const row = await env.ALBUM_DB.prepare("select * from logins where state = ? and expires_at > ?").bind(state, Date.now()).first();
  const done = (result, more = []) => redirect(`${url.origin}${BASE}${row?.back ?? "/album"}?line=${result}`, [cookie(LOGIN, "", 0, `${BASE}/api`), ...more]);
  if (url.searchParams.get("error")) return done("cancel");
  const code = url.searchParams.get("code");
  if (!row || !code) return done("error");
  // 同じ戻りURLは1回だけ
  const used = await env.ALBUM_DB.prepare("update logins set verifier = '' where state = ? and verifier <> ''").bind(state).run();
  if (used.meta.changes !== 1) return done("error");

  const api = env.LINE_API_BASE || "https://api.line.me";
  const form = (path, body) => fetch(api + path, { method: "POST", body: new URLSearchParams(body) });
  const tr = await form("/oauth2/v2.1/token", {
    grant_type: "authorization_code",
    code,
    redirect_uri: `${url.origin}${BASE}/api/callback`,
    client_id: env.LINE_CHANNEL_ID,
    client_secret: env.LINE_CHANNEL_SECRET,
    code_verifier: row.verifier,
  });
  if (!tr.ok) return done("error");
  const { id_token } = await tr.json();
  // 署名・期限・あて先・nonce は LINE の確認の窓口で確かめてもらう
  const vr = await form("/oauth2/v2.1/verify", { id_token: id_token || "", client_id: env.LINE_CHANNEL_ID, nonce: row.nonce });
  if (!vr.ok) return done("error");
  const { sub } = await vr.json();
  if (!sub) return done("error");
  const user = await digest(`kadosoba-line:${sub}`);

  // 始めた画面にそのまま戻ってきた
  if (readCookie(request, LOGIN) === state) {
    await env.ALBUM_DB.prepare("delete from logins where state = ?").bind(state).run();
    return done("ok", [await startSession(env, user)]);
  }
  // 別の画面に戻ってきた（ホーム画面のカドソバで始めて、Safari に戻ったなど）。
  // 他人が始めたログインを知らずに認めてしまわないよう、本人に「はい」を押してもらってから進める
  if (!row.handoff) return done("error");
  const confirm = random();
  await env.ALBUM_DB.prepare("update logins set user_id = ?, confirm = ? where state = ?").bind(user, await digest(confirm), state).run();
  return done("confirm", [cookie(CONFIRM, confirm, LOGIN_MINUTES * 60, `${BASE}/api`)]);
}

async function confirmLogin(request, env) {
  const key = readCookie(request, CONFIRM);
  const clear = cookie(CONFIRM, "", 0, `${BASE}/api`);
  const row = key && (await env.ALBUM_DB.prepare("update logins set approved = 1, confirm = null where confirm = ? and expires_at > ? returning user_id").bind(await digest(key), Date.now()).first());
  if (!row) return json({ error: "expired" }, 410, { "Set-Cookie": clear });
  // 「はい」を押したこの画面でも、そのまま使えるようにする
  const res = json({ ok: true });
  res.headers.append("Set-Cookie", clear);
  res.headers.append("Set-Cookie", await startSession(env, row.user_id));
  return res;
}

async function claim(request, env) {
  const body = await request.json().catch(() => null);
  const secret = typeof body?.secret === "string" ? body.secret : "";
  if (secret.length < 40 || secret.length > 64) return json({ error: "bad" }, 400);
  const h = await digest(secret);
  const row = await env.ALBUM_DB.prepare("delete from logins where handoff = ? and approved = 1 and expires_at > ? returning user_id").bind(h, Date.now()).first();
  if (row) return json({ ok: true }, 200, { "Set-Cookie": await startSession(env, row.user_id) });
  const wait = await env.ALBUM_DB.prepare("select 1 from logins where handoff = ? and expires_at > ?").bind(h, Date.now()).first();
  return json({ ok: false, wait: Boolean(wait) });
}

/** 送られてきたアルバムを確かめて {コード: [枚数, 時刻]} にする。形のおかしいものは捨てる */
function clean(input, now) {
  const out = {};
  if (typeof input !== "object" || input === null || Array.isArray(input)) return out;
  for (const [code, v] of Object.entries(input).slice(0, MAX_CARDS)) {
    if (!CODE.test(code) || !Array.isArray(v)) continue;
    const [n, t] = v;
    if (!Number.isInteger(n) || n < 0 || n > 99 || !Number.isFinite(t) || t < 0) continue;
    out[code] = [n, Math.min(Math.floor(t), now)]; // 時計の進んだ端末がずっと勝たないように
  }
  return out;
}

/** 見た目と表紙を確かめて {名前: [値, 時刻]} にする。合わせ方はカードと同じ（新しいほう） */
function cleanPrefs(input, now) {
  const out = {};
  if (typeof input !== "object" || input === null || Array.isArray(input)) return out;
  for (const [key, v] of Object.entries(input).slice(0, MAX_PREFS)) {
    if (!PREF.test(key) || !Array.isArray(v)) continue;
    const [value, t] = v;
    if (typeof value !== "string" || !PREF_VALUE.test(value) || !Number.isFinite(t) || t < 0) continue;
    out[key] = [value, Math.min(Math.floor(t), now)];
  }
  return out;
}

function merge(saved, sent) {
  const out = { ...saved };
  for (const [code, v] of Object.entries(sent)) {
    if (!out[code] || v[1] > out[code][1]) out[code] = v;
  }
  return out;
}

async function syncAlbum(request, env, user) {
  const text = await request.text();
  if (text.length > MAX_BODY) return json({ error: "too_large" }, 413);
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return json({ error: "bad_json" }, 400);
  }
  const now = Date.now();
  const sent = clean(body?.items, now);
  const sentPrefs = cleanPrefs(body?.prefs, now); // 前の画面を開いたままの人は送ってこない（保存済みの分はそのまま残る）
  // 2つの端末が同時に保存しても片方が消えないよう、読んだときから変わっていなければ書く。変わっていたら読み直す
  for (let i = 0; i < 5; i++) {
    const row = await env.ALBUM_DB.prepare("select data, prefs, rev from albums where user_id = ?").bind(user.user_id).first();
    const saved = row ? JSON.parse(row.data) : {};
    const merged = merge(saved, sent);
    if (Object.keys(merged).length > MAX_CARDS) return json({ error: "too_many" }, 413);
    const prefs = merge(row?.prefs ? JSON.parse(row.prefs) : {}, sentPrefs);
    if (Object.keys(prefs).length > MAX_PREFS) return json({ error: "too_many" }, 413);
    const data = JSON.stringify(merged);
    const look = Object.keys(prefs).length ? JSON.stringify(prefs) : null;
    if (row && data === row.data && look === (row.prefs ?? null)) return json({ items: merged, prefs });
    const res = row
      ? await env.ALBUM_DB.prepare("update albums set data = ?, prefs = ?, rev = rev + 1, updated_at = ? where user_id = ? and rev = ?").bind(data, look, now, user.user_id, row.rev).run()
      : await env.ALBUM_DB.prepare("insert into albums (user_id, data, prefs, rev, updated_at) values (?, ?, ?, 1, ?) on conflict(user_id) do nothing").bind(user.user_id, data, look, now).run();
    if (res.meta.changes === 1) return json({ items: merged, prefs });
  }
  return json({ error: "busy" }, 409);
}

/** ひとことポスト。だれが送ったかは残さない。続けて送れないようにするための印（IPを日ごとに元に戻せない形にしたもの）は1日で消す */
async function savePost(request, env) {
  const text = await request.text();
  if (text.length > 4000) return json({ error: "too_large" }, 413);
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return json({ error: "bad_json" }, 400);
  }
  const words = typeof body?.body === "string" ? body.body.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, "").trim() : "";
  if (!POST_KINDS.includes(body?.kind) || !words || [...words].length > MAX_POST) return json({ error: "bad" }, 400);
  const now = Date.now();
  const since = now - DAY;
  const ua = request.headers.get("User-Agent") || "";
  const device = /iP(hone|od)/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : "PC";
  const sender = await digest(`post:${Math.floor(now / DAY)}:${request.headers.get("CF-Connecting-IP") || ""}:${env.LINE_CHANNEL_SECRET || ""}`);
  await env.ALBUM_DB.prepare("update posts set sender = null where sender is not null and created_at < ?").bind(since).run();
  const n = await env.ALBUM_DB.prepare("select count(*) as total, coalesce(sum(sender = ?1), 0) as mine from posts where created_at >= ?2").bind(sender, since).first();
  if (n.total >= POSTS_PER_DAY || n.mine >= POSTS_PER_LINE) return json({ error: "too_many" }, 429);
  await env.ALBUM_DB.prepare("insert into posts (kind, body, device, sender, created_at) values (?, ?, ?, ?, ?)").bind(body.kind, words, device, sender, now).run();
  return json({ ok: true });
}

const jstDay = (ms) => new Date(ms + 9 * 3600000).toISOString().slice(0, 10);

/** 予約・新商品のクリックを1つ足す。だれが押したかは残さない（IP も印も保存しない）。ロボットらしいものは数えない */
async function countClick(request, env) {
  const text = await request.text();
  if (text.length > 300) return json({ error: "too_large" }, 413);
  let b;
  try {
    b = JSON.parse(text);
  } catch {
    return json({ error: "bad_json" }, 400);
  }
  if (typeof b?.item !== "string" || !ITEM.test(b.item) || !SHOPS.includes(b?.shop)) return json({ error: "bad" }, 400);
  if (/bot|crawl|spider|slurp|headless/i.test(request.headers.get("User-Agent") || "bot")) return json({ ok: true, counted: false });
  const day = jstDay(Date.now());
  const up = await env.ALBUM_DB.prepare("update product_clicks set n = n + 1 where day = ? and item = ? and shop = ?").bind(day, b.item, b.shop).run();
  if (up.meta.changes === 0) {
    const { rows } = await env.ALBUM_DB.prepare("select count(*) as rows from product_clicks where day = ?").bind(day).first();
    if (rows >= CLICK_ROWS) return json({ error: "too_many" }, 429);
    await env.ALBUM_DB.prepare("insert into product_clicks (day, item, shop, n) values (?, ?, ?, 1) on conflict(day, item, shop) do update set n = n + 1").bind(day, b.item, b.shop).run();
  }
  return json({ ok: true, counted: true });
}

/** お店（公式サイトを除く）へのクリックの多い順。**購入の数ではない**ので、画面でもそう書く。10分は同じ答えを使い回す */
async function popular(env) {
  const { results } = await env.ALBUM_DB.prepare("select item, sum(n) as clicks from product_clicks where day >= ? and shop <> 'official' group by item order by clicks desc, item limit 20")
    .bind(jstDay(Date.now() - (POPULAR_DAYS - 1) * DAY)).all();
  return json({ days: POPULAR_DAYS, items: results }, 200, { "Cache-Control": "public, max-age=600" });
}

export async function onRequest({ request, env }) {
  const url = new URL(request.url);
  const path = url.pathname.slice(`${BASE}/api`.length);
  const ready = Boolean(env.ALBUM_DB && env.LINE_CHANNEL_ID && env.LINE_CHANNEL_SECRET);
  try {
    if (path === "/me" && request.method === "GET") {
      return json({ ready, user: ready && Boolean(await currentUser(request, env)) });
    }
    if (path === "/popular" && request.method === "GET" && env.ALBUM_DB) return await popular(env);
    if (path === "/click" && request.method === "POST" && env.ALBUM_DB) {
      if (request.headers.get("Origin") !== url.origin) return json({ error: "origin" }, 403);
      return await countClick(request, env);
    }
    if (path === "/post" && request.method === "POST" && env.ALBUM_DB) {
      if (request.headers.get("Origin") !== url.origin) return json({ error: "origin" }, 403);
      return await savePost(request, env);
    }
    if (!ready) return json({ error: "not_ready" }, 503);
    if (request.method === "GET") {
      if (path === "/login") return await login(request, env, url);
      if (path === "/callback") return await callback(request, env, url);
      return json({ error: "not_found" }, 404);
    }
    if (request.method !== "POST") return json({ error: "method" }, 405);
    // よそのサイトから勝手に押されないように
    if (request.headers.get("Origin") !== url.origin) return json({ error: "origin" }, 403);
    if (path === "/confirm") return await confirmLogin(request, env);
    if (path === "/claim") return await claim(request, env);
    const user = await currentUser(request, env);
    if (path === "/logout") {
      await env.ALBUM_DB.prepare("delete from sessions where token_hash = ?").bind(await digest(readCookie(request, SESSION))).run();
      return json({ ok: true }, 200, { "Set-Cookie": cookie(SESSION, "", 0) });
    }
    if (!user) return json({ error: "login" }, 401);
    if (path === "/album") return await syncAlbum(request, env, user);
    if (path === "/delete") {
      await env.ALBUM_DB.batch(["albums", "sessions", "logins"].map((t) => env.ALBUM_DB.prepare(`delete from ${t} where user_id = ?`).bind(user.user_id))
        .concat(env.ALBUM_DB.prepare("delete from users where id = ?").bind(user.user_id)));
      return json({ ok: true }, 200, { "Set-Cookie": cookie(SESSION, "", 0) });
    }
    return json({ error: "not_found" }, 404);
  } catch (e) {
    console.error("album api", path, e?.message);
    // ログインの途中の失敗は、文字だけの画面で止めずにアルバムへ戻す
    if (path === "/login" || path === "/callback") return redirect(`${url.origin}${BASE}/album?line=error`);
    return json({ error: "server" }, 500);
  }
}
