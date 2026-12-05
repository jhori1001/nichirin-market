import type { Metadata } from "next";
import Link from "next/link";
import { fetchAllCards } from "@/lib/api";
import { isLandscape } from "@/lib/cardImage";
import { guideBySlug } from "@/lib/guides";
import { SITE } from "@/lib/site";
import type { CardSummary } from "@/lib/types";
import { CardPic, Figure, GuideHead, MoreGuides, Point } from "@/components/GuideParts";

export const dynamic = "force-static";
const SLUG = "rarity-parallel";
const g = guideBySlug(SLUG)!;

export const metadata: Metadata = {
  title: `${g.title}｜${SITE.game}`,
  description: g.description,
  alternates: { canonical: `/guide/${SLUG}` },
};

// MR は3弾（2026-12-03）から
const RARITIES = ["C", "R", "SR", "UR", "MR", "PR"];
const yen = (n: number) => `${n.toLocaleString("ja-JP")}円`;
const median = (a: number[]) => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
};
/** 相場の目安: フリマの販売中の平均、無ければショップ参考価格 */
const priceOf = (c: CardSummary) => c.display_price ?? c.shop_price?.price ?? null;
const kindOf = (c: CardSummary) => (c.is_parallel ? `${c.rarity} パラレル` : c.rarity ?? "—");

export default async function Page() {
  const res = await fetchAllCards({ sort: "card_id" });
  const cards = res.ok ? res.data : [];
  const series = [...new Set(cards.map((c) => c.series ?? "プロモ"))].sort();
  const kinds = [...RARITIES.flatMap((r) => [r, `${r} パラレル`])].filter((k) => cards.some((c) => kindOf(c) === k));
  const count = (s: string, k: string) => cards.filter((c) => (c.series ?? "プロモ") === s && kindOf(c) === k).length;
  const parallels = cards.filter((c) => c.is_parallel);
  const stats = kinds.map((k) => {
    const ps = cards.filter((c) => kindOf(c) === k).map(priceOf).filter((p): p is number => p != null);
    return { k, n: cards.filter((c) => kindOf(c) === k).length, priced: ps.length, med: median(ps), max: ps.length ? Math.max(...ps) : null };
  });

  const withMed = stats.filter((s) => s.med != null);
  const low = withMed.length ? withMed.reduce((a, b) => (b.med! < a.med! ? b : a)) : null;
  const high = withMed.length ? withMed.reduce((a, b) => (b.med! > a.med! ? b : a)) : null;

  return (
    <article className="doc guide">
      <GuideHead
        slug={SLUG}
        lead={
          <>
            {SITE.game}のカードには、C・R・SR・UR などのレアリティと、通常版とは別のパラレル版があります。
            このページでは、当サイトに登録しているカードを弾とレアリティごとに数え、レアリティごとの値段の目安をまとめました。
            数字は毎晩の更新で作り直しています。
          </>
        }
      />

      <h2>1. 弾・レアリティごとの枚数</h2>
      <p>
        当サイトに登録しているカードは、いま <strong>{cards.length}枚</strong> です（通常版とパラレル版は別に数えています）。
        弾ごと・レアリティごとの内訳は次のとおりです。
      </p>
      <div className="guide-table-wrap">
        <table className="guide-table">
          <thead>
            <tr>
              <th>レアリティ</th>
              {series.map((s) => (
                <th key={s}>{s}</th>
              ))}
              <th>合計</th>
            </tr>
          </thead>
          <tbody>
            {kinds.map((k) => (
              <tr key={k}>
                <th>{k}</th>
                {series.map((s) => (
                  <td key={s}>{count(s, k) || "—"}</td>
                ))}
                <td>{cards.filter((c) => kindOf(c) === k).length}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        どの弾も、C や R のように枚数の多いレアリティと、UR のように少ないレアリティがあります。
        枚数が少ないレアリティほど、パックから出にくく、値段も高くなりやすい傾向があります。
        PR はプロモーションカードで、イベントやキャンペーンなど、パック以外で配られるカードです。
      </p>

      <h2>2. パラレル版とは</h2>
      <p>
        パラレル版は、通常版と同じキャラクター・同じレアリティでありながら、別のカードとして作られている特別な版です。
        当サイトに登録しているパラレル版は <strong>{parallels.length}枚</strong> で、レアリティは {[...new Set(parallels.map((c) => c.rarity))].join("・")} です。
        フリマでは「パラレル」「UR＊」のように書かれて出品されることが多く、通常版よりも高い値段が付くことがほとんどです。
      </p>
      <Figure caption="当サイトに登録しているパラレル版のカード。押すとそのカードの相場のページが開きます。">
        <div className="guide-cards guide-cards-grid">
          {parallels.map((c) => (
            <Link key={c.konami_image_key} href={`/cards/${encodeURIComponent(c.card_id ?? c.konami_image_key)}`} className="guide-card-link">
              <CardPic imageKey={c.konami_image_key} alt={`${c.name}（${c.rarity} パラレル）`} width={96} landscape={isLandscape(c)} />
              <span>{c.name}</span>
            </Link>
          ))}
        </div>
      </Figure>
      <Point title="パラレル版を買うときは">
        タイトルにパラレルと書かれていても、写真が通常版だったり、その逆だったりすることがあります。
        値段の差が大きいので、写真でかならず確かめましょう。くわしくは
        <Link href="/guide/buying-checklist">フリマでカードを買う前のチェックリスト</Link>へ。
      </Point>

      <h2>3. レアリティごとの値段の目安</h2>
      <p>
        レアリティごとに、各カードの値段の<strong>まん中の値（中央値）</strong>と、いちばん高いカードの値段をまとめました。
        値段は、フリマの相場（販売中の平均）が出ているカードはその金額、出ていないカードはショップ参考価格を使っています。
        平均ではなく中央値にしているのは、1枚だけ極端に高いカードがあっても、目安がそれに引っぱられないようにするためです。
      </p>
      <div className="guide-table-wrap">
        <table className="guide-table">
          <thead>
            <tr>
              <th>レアリティ</th>
              <th>枚数</th>
              <th>値段の中央値</th>
              <th>いちばん高い</th>
            </tr>
          </thead>
          <tbody>
            {stats.map((s) => (
              <tr key={s.k}>
                <th>{s.k}</th>
                <td>{s.n}</td>
                <td>{s.med != null ? yen(s.med) : "—"}</td>
                <td>{s.max != null ? yen(s.max) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        {low && high ? (
          <>
            いちばん手に入れやすい {low.k} の中央値は {yen(low.med!)}、いちばん高い {high.k} の中央値は {yen(high.med!)} です。
          </>
        ) : null}
        同じレアリティの中でも、キャラクターの人気で値段に大きな差があります。
        値段は日々動くので、欲しいカードはそれぞれのページで最新の数字とグラフを確かめてください。
        いま値段の高いカードは<Link href="/ranking">ランキング</Link>でも見られます。
      </p>

      <h2>4. 集めるときの考え方</h2>
      <ul>
        <li>遊ぶためにデッキをそろえるなら、まず通常版で必要な枚数をそろえ、パラレル版は「好きなキャラクターだけ」にすると無理がありません</li>
        <li>枚数の多いレアリティは、1枚ずつ買うよりまとめて手に入れたほうが安いこともあります。ただし欲しいカードが入っているかは確かめましょう</li>
        <li>新しい弾が出た直後は値段が高く、しばらくすると落ち着くことがよくあります。急がないカードは、グラフを見ながら待つのも一つの方法です</li>
      </ul>

      <MoreGuides current={SLUG} />
    </article>
  );
}
