// カード画像を DB から取り出して public/img/cards/ に書く（2026-11-23〜、静的書き出し用）。
//
//   DATABASE_URL=... node scripts/export-images.mjs
//
// 以前は /img/cards/[key]/[file] の道（route.ts）が見に来た人のたびに DB から返していたが、
// Cloudflare Pages には作り置きのファイルしか置けないので、組み立ての前にここで全部ファイルにする。
// 書き出したファイルはリポジトリには入れない（.gitignore 済み。カード画像はDBの中だけに置く決まり）。
// SITE_KEY=official_code にすると、アイカツと同じ「カード番号ごとのフォルダ」で書く。
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { neon } from "@neondatabase/serverless";

const raw = process.env.DATABASE_URL;
if (!raw) throw new Error("DATABASE_URL がありません");
const sql = neon(raw.replace(/^postgresql\+psycopg:\/\//, "postgresql://").replace(/^postgres:\/\//, "postgresql://"));
const KEY = process.env.SITE_KEY === "official_code" ? "official_code" : "konami_image_key";
const OUT = path.join(process.cwd(), "public", "img", "cards");
const PAGE = 40;

let lastId = 0;
let count = 0;
for (;;) {
  const rows = await sql.query(
    `select i.id, c.${KEY} as key, i.side, i.variant, encode(i.data, 'base64') as b64
       from card_images i join cards c on c.id = i.card_pk
      where i.id > $1 and c.${KEY} is not null
      order by i.id limit ${PAGE}`,
    [lastId],
  );
  if (rows.length === 0) break;
  for (const r of rows) {
    const dir = path.join(OUT, r.key);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, `${r.side}-${r.variant}.webp`), Buffer.from(r.b64, "base64"));
    count++;
  }
  lastId = rows.at(-1).id;
}
console.log(`カード画像を書き出した: ${count}枚 → ${OUT}`);
