import type { Metadata } from "next";
import Link from "next/link";
import { fetchAllCards } from "@/lib/api";
import { effectivePrice } from "@/lib/effectivePrice";
import { stripDisplaySuffix } from "@/lib/format";
import { guideBySlug } from "@/lib/guides";
import { SITE } from "@/lib/site";
import type { CardSummary } from "@/lib/types";
import { GuideHead, MoreGuides, Point } from "@/components/GuideParts";

export const dynamic = "force-static";
const SLUG = "series-difference";
const g = guideBySlug(SLUG)!;

export const metadata: Metadata = {
  title: `${g.title}｜${SITE.game}`,
  description: g.description,
  alternates: { canonical: `/guide/${SLUG}` },
};

const yen = (n: number) => `${n.toLocaleString("ja-JP")}円`;
const href = (c: CardSummary) => `/cards/${encodeURIComponent(c.card_id ?? c.konami_image_key)}`;
const kind = (c: CardSummary) => `${c.rarity ?? ""}${c.is_parallel ? " パラレル" : ""}`;

export default async function Page() {
  const res = await fetchAllCards({ sort: "card_id" });
  const all = (res.ok ? res.data : []).filter((c) => c.card_type === "battle" && c.series);
  const seriesList = [...new Set(all.map((c) => c.series as string))].sort();

  // 同じ名前・同じレアリティ・同じパラレル区分のカードが、2つ以上の弾にあるもの
  const groups = new Map<string, CardSummary[]>();
  for (const c of all) {
    const key = `${stripDisplaySuffix(c.name)}|${c.rarity}|${c.is_parallel}`;
    groups.set(key, [...(groups.get(key) ?? []), c]);
  }
  const confusing = [...groups.values()]
    .filter((list) => new Set(list.map((c) => c.series)).size > 1)
    .sort((a, b) => b.length - a.length || (stripDisplaySuffix(a[0].name) > stripDisplaySuffix(b[0].name) ? 1 : -1));
  const confusingCards = confusing.reduce((n, l) => n + l.length, 0);
  // 値段の差がいちばん大きい組
  const gaps = confusing
    .map((list) => {
      const ps = list.map((c) => ({ c, p: effectivePrice(c) })).filter((x): x is { c: CardSummary; p: number } => x.p != null);
      if (ps.length < 2) return null;
      ps.sort((a, b) => b.p - a.p);
      return { hi: ps[0], lo: ps[ps.length - 1], gap: ps[0].p - ps[ps.length - 1].p };
    })
    .filter((x): x is NonNullable<typeof x> => x != null)
    .sort((a, b) => b.gap - a.gap);
  const biggest = gaps[0];

  return (
    <article className="doc guide">
      <GuideHead
        slug={SLUG}
        lead={
          <>
            {SITE.game}は弾が進むごとに、同じキャラクター・同じレアリティのカードが別の絵柄で増えていきます。
            フリマでは「竈門炭治郎 UR」のように名前とレアリティだけで出品されることが多く、どの弾のカードなのか分からないことがよくあります。
            このページでは、弾の見分け方と、取り違えやすいカードの一覧をまとめました。
          </>
        }
      />

      <h2>1. 取り違えやすいカードはどれくらいあるか</h2>
      <p>
        当サイトに登録しているバトルカード（{seriesList.join("・")}）のうち、
        名前・レアリティ・パラレル区分まで同じカードが2つ以上の弾にある組は <strong>{confusing.length}組</strong>、
        カードの枚数にすると <strong>{confusingCards}枚</strong> です。
        これらは、出品のタイトルに番号や弾が書かれていないと、どの弾のカードか決められません。
      </p>
      {biggest ? (
        <p>
          しかも、弾が違うと値段も大きく違うことがあります。たとえばいまの目安では、
          <Link href={href(biggest.hi.c)}>
            {stripDisplaySuffix(biggest.hi.c.name)} {kind(biggest.hi.c)}（{biggest.hi.c.card_id}）
          </Link>
          が{yen(biggest.hi.p)}、
          <Link href={href(biggest.lo.c)}>
            {biggest.lo.c.series}の同じ{kind(biggest.lo.c)}（{biggest.lo.c.card_id}）
          </Link>
          が{yen(biggest.lo.p)}で、{yen(biggest.gap)}の差があります。弾を確かめずに買うと、思っていたのと違うカードが届くことがあります。
        </p>
      ) : null}

      <h2>2. 見分け方（いちばん確実なのは番号）</h2>
      <ol>
        <li>
          <strong>カード番号を見る</strong>：バトルカードは裏面の右上、サポートカードは裏面の右下に「A03-001」のような番号が刷られています。
          頭の「A01」「A02」「A03」が、そのまま1弾・2弾・3弾を表しています。出品の写真に裏面があれば、ここを見るのが確実です
        </li>
        <li>
          <strong>タイトルの「〇弾」「第〇弾」を見る</strong>：出品者が弾を書いてくれていることもあります。ただし書き間違いもあるので、写真と合わせて確かめましょう
        </li>
        <li>
          <strong>絵柄と必殺技の名前を見る</strong>：同じキャラクターでも、弾ごとに絵柄と必殺技が違います。
          カードのページの表面・裏面の画像と見比べると見分けられます
        </li>
        <li>
          <strong>パラレルかどうかは右下を見る</strong>：パラレル版はレアリティの表記が「UR＊」のように星印付きです。3弾からは UR より上の「MR」もあります
        </li>
      </ol>
      <Point title="当サイトの相場での扱い">
        当サイトでは、番号か弾が書かれていて、どの弾のカードか決められる出品だけを、そのカードの相場に数えています。
        決められない出品は、どちらかに入れてしまうと相場がずれるので、<strong>どちらにも入れていません</strong>。
        そのため、新しい弾が出た直後は、出品があっても「データ無」と出ることがあります。
      </Point>

      <h2>3. 取り違えやすいカードの一覧</h2>
      <p>名前・レアリティ・パラレル区分が同じで、弾だけが違うカードの組です。番号を押すと、それぞれの相場のページが開きます。</p>
      <div className="guide-table-wrap">
        <table className="guide-table">
          <thead>
            <tr>
              <th>カード</th>
              {seriesList.map((s) => (
                <th key={s}>{s}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {confusing.map((list) => {
              const c0 = list[0];
              return (
                <tr key={`${c0.name}-${c0.rarity}-${c0.is_parallel}`}>
                  <th>
                    {stripDisplaySuffix(c0.name)} {kind(c0)}
                  </th>
                  {seriesList.map((s) => {
                    const hit = list.filter((c) => c.series === s);
                    return (
                      <td key={s}>
                        {hit.length
                          ? hit.map((c, i) => {
                              const p = effectivePrice(c);
                              return (
                                <span key={c.id}>
                                  {i > 0 ? " / " : ""}
                                  <Link href={href(c)}>{c.card_id}</Link>
                                  {p != null ? <small> {yen(p)}</small> : null}
                                </span>
                              );
                            })
                          : "—"}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <h2>4. フリマで探すときのコツ</h2>
      <ul>
        <li>検索するときは、名前に「3弾」や番号（例: A03-001）を足すと、目当ての弾の出品が見つかりやすくなります</li>
        <li>番号が書かれていない出品は、写真で番号・絵柄を確かめるか、出品者に質問してから買うと安心です</li>
        <li>まとめ売りは、いくつかの弾のカードが混ざっていることがあります。中身の一覧と写真を見比べましょう</li>
      </ul>
      <p>
        買う前に確かめたいことは<Link href="/guide/buying-checklist">フリマでカードを買う前のチェックリスト</Link>に、
        3弾のカードは<Link href="/guide/series-3">3弾のカードリストと相場</Link>にまとめています。
      </p>

      <MoreGuides current={SLUG} />
    </article>
  );
}
