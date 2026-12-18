// カード画像を DB から取り出して public/img/cards/ に書く（2026-11-23〜、静的書き出し用）。
//
//   DATABASE_URL=... node scripts/export-images.mjs
//
// 以前は /img/cards/[key]/[file] の道（route.ts）が見に来た人のたびに DB から返していたが、
// Cloudflare Pages には作り置きのファイルしか置けないので、組み立ての前にここで全部ファイルにする。
// 書き出したファイルはリポジトリには入れない（.gitignore 済み。カード画像はDBの中だけに置く決まり）。
// SITE_KEY=official_code にすると、アイカツと同じ「カード番号ごとのフォルダ」で書く。
//
// 2026-12-18〜: 変わった画像だけ読む。
// 毎回ぜんぶ読むと、Neon の転送量（無料プランは月5GB）が書き出しのたびに数十MBずつ増える
// （12月は18日で アイカツ 3.7GB・カドソバ 5.6GB）。ワークフローは public/img/cards を
// Actions のキャッシュに残しておき、ここでは「画像の一覧と md5」だけ先に読んで、
// 前回の書き出し（frontend/.card-images-manifest.json）と違うものだけ中身を取りに行く。キャッシュが無ければ全部読む（前と同じ）。
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { neon } from "@neondatabase/serverless";

const raw = process.env.DATABASE_URL;
if (!raw) throw new Error("DATABASE_URL がありません");
const sql = neon(raw.replace(/^postgresql\+psycopg:\/\//, "postgresql://").replace(/^postgres:\/\//, "postgresql://"));
const KEY = process.env.SITE_KEY === "official_code" ? "official_code" : "konami_image_key";
const OUT = path.join(process.cwd(), "public", "img", "cards");
// 一覧はサイトに出さないよう public の外に置く（キャッシュには画像と一緒に入れる）
const MANIFEST = path.join(process.cwd(), ".card-images-manifest.json");
const PAGE = 40;

const fileOf = (r) => path.join(OUT, r.key, `${r.side}-${r.variant}.webp`);

// 前回書いたもの（id → { file, h }）
let prev = {};
try {
  prev = JSON.parse(readFileSync(MANIFEST, "utf-8"));
} catch {
  prev = {};
}

// 今の一覧（中身は読まない。md5 は DB の中で計算するので転送は小さい）
const list = [];
for (let lastId = 0; ; ) {
  const rows = await sql.query(
    `select i.id, c.${KEY} as key, i.side, i.variant, md5(i.data) as h
       from card_images i join cards c on c.id = i.card_pk
      where i.id > $1 and c.${KEY} is not null
      order by i.id limit 2000`,
    [lastId],
  );
  if (rows.length === 0) break;
  list.push(...rows);
  lastId = rows.at(-1).id;
}

const next = {};
const need = [];
for (const r of list) {
  const file = fileOf(r);
  next[r.id] = { file: path.relative(OUT, file), h: r.h };
  const p = prev[r.id];
  if (!p || p.h !== r.h || p.file !== next[r.id].file || !existsSync(file)) need.push(r.id);
}

// 無くなった画像・置き場所が変わった画像の古いファイルは消す
let removed = 0;
for (const [id, p] of Object.entries(prev)) {
  if (!next[id] || next[id].file !== p.file) {
    rmSync(path.join(OUT, p.file), { force: true });
    removed++;
  }
}

// 変わった画像だけ中身を取りに行く
let written = 0;
for (let i = 0; i < need.length; i += PAGE) {
  const ids = need.slice(i, i + PAGE);
  const rows = await sql.query(
    `select i.id, c.${KEY} as key, i.side, i.variant, encode(i.data, 'base64') as b64
       from card_images i join cards c on c.id = i.card_pk
      where i.id = any($1::bigint[])`,
    [ids],
  );
  for (const r of rows) {
    const file = fileOf(r);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, Buffer.from(r.b64, "base64"));
    written++;
  }
}

mkdirSync(OUT, { recursive: true });
writeFileSync(MANIFEST, JSON.stringify(next));
console.log(
  `カード画像: 全${list.length}枚（新しく読んだ ${written}枚・前回のまま ${list.length - need.length}枚・消した ${removed}枚） → ${OUT}`,
);
