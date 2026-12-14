import type { Metadata } from "next";
import { ColumnIndex } from "@/components/ColumnIndex";
import { SITE } from "@/lib/site";

export const dynamic = "force-static";

// ガイドはコラムにまとめた（2026-12-14、アイカツと同じ）。一覧はコラムと同じ中身を出し、正規のアドレスは /column にする
export const metadata: Metadata = {
  title: `コラム｜${SITE.game}の相場まとめ・カードの集め方`,
  description: `${SITE.game}（${SITE.gameShort}）のカード相場のまとめや、カードを集める人向けの読み物です。`,
  alternates: { canonical: "/column" },
};

export default function GuideIndex() {
  return <ColumnIndex />;
}
