import type { Metadata } from "next";
import { ColumnIndex } from "@/components/ColumnIndex";
import { SITE } from "@/lib/site";

export const dynamic = "force-static";

export const metadata: Metadata = {
  title: `コラム｜${SITE.game}の相場まとめ・カードの集め方`,
  description: `${SITE.game}（バトスラ）のカード相場のまとめ、新弾・キャラクター別の値段、フリマで買うときの注意など、カードを集める人向けの読み物です。`,
  alternates: { canonical: "/column" },
};

export default function ColumnPage() {
  return <ColumnIndex />;
}
