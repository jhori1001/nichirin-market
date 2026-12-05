import type { Metadata } from "next";
import Link from "next/link";
import { fetchAllCards } from "@/lib/api";
import { isLandscape } from "@/lib/cardImage";
import { effectivePrice } from "@/lib/effectivePrice";
import { stripDisplaySuffix } from "@/lib/format";
import { guideBySlug } from "@/lib/guides";
import { SITE } from "@/lib/site";
import type { CardSummary } from "@/lib/types";
import { CardPic, Figure, GuideHead, MoreGuides, Point } from "@/components/GuideParts";

export const dynamic = "force-static";
const SLUG = "series-3";
const g = guideBySlug(SLUG)!;
const SERIES = "3弾";

export const metadata: Metadata = {
  title: `${g.title}｜${SITE.game}`,
  description: g.description,
  alternates: { canonical: `/guide/${SLUG}` },
};

const yen = (n: number) => `${n.toLocaleString("ja-JP")}円`;
const RARITY_ORDER = ["MR", "UR", "SR", "R", "C"];
const href = (c: CardSummary) => `/cards/${encodeURIComponent(c.card_id ?? c.konami_image_key)}`;
const sourceOf = (c: CardSummary) =>
  c.display_price != null ? (c.display_basis === "sold" ? "売れた価格" : "フリマ") : c.shop_price ? "ショップ" : null;

export default async function Page() {
  const res = await fetchAllCards({ sort: "card_id" });
  const all = res.ok ? res.data : [];
  const cards = all.filter((c) => c.series === SERIES);
  const battle = cards.filter((c) => c.card_type === "battle");
  const support = cards.filter((c) => c.card_type !== "battle");
  const older = all.filter((c) => c.series && c.series !== SERIES);
  const olderNames = new Set(older.map((c) => stripDisplaySuffix(c.name)));

  const byRarity = RARITY_ORDER.map((r) => ({
    r,
    battle: battle.filter((c) => c.rarity === r && !c.is_parallel).length,
    parallel: battle.filter((c) => c.rarity === r && c.is_parallel).length,
    support: support.filter((c) => c.rarity === r).length,
  })).filter((x) => x.battle + x.parallel + x.support > 0);

  const names = [...new Set(battle.map((c) => stripDisplaySuffix(c.name)))];
  const returning = names.filter((n) => olderNames.has(n));
  const newcomers = names.filter((n) => !olderNames.has(n));
  const mr = battle.filter((c) => c.rarity === "MR");
  const parallels = battle.filter((c) => c.is_parallel);
  const priced = cards
    .map((c) => ({ c, p: effectivePrice(c) }))
    .filter((x): x is { c: CardSummary; p: number } => x.p != null)
    .sort((a, b) => b.p - a.p);
  const fleaCount = cards.filter((c) => c.display_price != null).length;
  const top = priced.slice(0, 5);

  return (
    <article className="doc guide">
      <GuideHead
        slug={SLUG}
        lead={
          <>
            2026年12月3日に登場した{SITE.game}の3弾について、当サイトに登録した全{cards.length}枚を、
            レアリティ・キャラクター・相場の目安ごとにまとめました。新しく加わったレアリティ「MR」や、パラレル版の見分け方も説明しています。
            数字は毎晩の更新で作り直しています。
          </>
        }
      />

      <h2>1. 3弾の収録枚数</h2>
      <p>
        3弾は、バトルカード <strong>{battle.length}枚</strong>（番号 A03-001〜）とサポートカード <strong>{support.length}枚</strong> の、
        あわせて <strong>{cards.length}枚</strong> です。1弾・2弾と同じく各60枚の構成で、番号の頭が「A03」になっています。
        レアリティごとの内訳は次のとおりです（パラレル版は通常版と別に数えています）。
      </p>
      <div className="guide-table-wrap">
        <table className="guide-table">
          <thead>
            <tr>
              <th>レアリティ</th>
              <th>バトル</th>
              <th>うちパラレル</th>
              <th>サポート</th>
            </tr>
          </thead>
          <tbody>
            {byRarity.map((x) => (
              <tr key={x.r}>
                <th>{x.r}</th>
                <td>{x.battle + x.parallel || "—"}</td>
                <td>{x.parallel || "—"}</td>
                <td>{x.support || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>2. 新しいレアリティ「MR」</h2>
      <p>
        3弾でいちばん大きな変化は、UR よりも上のレアリティ <strong>MR</strong> が加わったことです。
        3弾の MR は{" "}
        {mr.map((c, i) => (
          <span key={c.id}>
            {i > 0 ? "・" : ""}
            <Link href={href(c)}>
              {stripDisplaySuffix(c.name)}（{c.card_id}）
            </Link>
          </span>
        ))}{" "}
        の{mr.length}枚だけで、同じキャラクターの UR とは別の絵柄で描かれています。
        カードの右下には「UR」ではなく「MR」と書かれているので、出品写真ではここを見ると確実です。
      </p>
      {mr.length > 0 ? (
        <Figure caption="3弾の MR。押すと相場のページが開きます。">
          <div className="guide-cards">
            {mr.map((c) => (
              <Link key={c.id} href={href(c)} className="guide-card-link">
                <CardPic imageKey={c.konami_image_key} alt={`${c.name}（MR）`} width={150} />
                <span>{stripDisplaySuffix(c.name)} MR</span>
              </Link>
            ))}
          </div>
        </Figure>
      ) : null}

      <h2>3. パラレル版</h2>
      <p>
        3弾のパラレル版は <strong>{parallels.length}枚</strong> です（{parallels.map((c) => `${stripDisplaySuffix(c.name)}（${c.card_id}）`).join("・")}）。
        どれも UR で、通常版の UR とは別の番号・別の絵柄になっています。パラレル版は右下のレアリティ表記が「UR＊」のように、
        星印（アスタリスク）付きになっているのが目印です。1弾・2弾は4枚ずつだったので、3弾は1枚少なくなっています。
      </p>
      {parallels.length > 0 ? (
        <Figure caption="3弾のパラレル版。右下に「UR＊」と書かれています。">
          <div className="guide-cards guide-cards-grid">
            {parallels.map((c) => (
              <Link key={c.id} href={href(c)} className="guide-card-link">
                <CardPic imageKey={c.konami_image_key} alt={`${c.name}（UR パラレル）`} width={110} />
                <span>{stripDisplaySuffix(c.name)}</span>
              </Link>
            ))}
          </div>
        </Figure>
      ) : null}

      <h2>4. 登場するキャラクター</h2>
      <p>
        バトルカードには <strong>{names.length}人</strong> のキャラクターが登場します。
        このうち <strong>{returning.length}人</strong>（{returning.join("・")}）は、1弾・2弾にもカードがあるキャラクターです。
        {newcomers.length > 0 ? (
          <>
            {" "}
            3弾で初めてバトルカードになったのは {newcomers.join("・")} です。
          </>
        ) : null}
        同じキャラクターのカードが複数の弾にあると、フリマでは名前だけでは見分けがつきません。
        見分け方は<Link href="/guide/series-difference">1弾・2弾・3弾の見分け方</Link>にまとめました。
      </p>
      <p>
        サポートカードは{support.length}枚で、
        {support
          .slice(0, 8)
          .map((c) => stripDisplaySuffix(c.name))
          .join("・")}
        {support.length > 8 ? " など" : ""}、物語の場面や登場人物を描いたカードがそろっています。
      </p>

      <h2>5. いまの相場の目安</h2>
      <p>
        いま値段の目安が出ているのは、{cards.length}枚中 <strong>{priced.length}枚</strong> です。
        このうちフリマの出品から相場（販売中の平均）を出せているのは{fleaCount}枚で、それ以外はカードショップの参考価格を目安にしています。
        登場したばかりの弾は出品が少なく、1件の値付けで平均が大きく動くので、数字は「いまの目安」として見てください。
      </p>
      {top.length > 0 ? (
        <>
          <p>値段の目安が高いカードは次のとおりです。</p>
          <div className="guide-table-wrap">
            <table className="guide-table">
              <thead>
                <tr>
                  <th>順位</th>
                  <th>カード</th>
                  <th>値段の目安</th>
                  <th>出どころ</th>
                </tr>
              </thead>
              <tbody>
                {top.map(({ c, p }, i) => (
                  <tr key={c.id}>
                    <th>{i + 1}</th>
                    <td>
                      <Link href={href(c)}>
                        {stripDisplaySuffix(c.name)} {c.rarity}
                        {c.is_parallel ? " パラレル" : ""}（{c.card_id}）
                      </Link>
                    </td>
                    <td>{yen(p)}</td>
                    <td>{sourceOf(c)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}

      <h2>6. 3弾の全カード</h2>
      <p>番号順の一覧です。カード名を押すと、そのカードの相場と値動きのグラフが見られます。</p>
      <div className="guide-table-wrap">
        <table className="guide-table">
          <thead>
            <tr>
              <th>番号</th>
              <th>カード</th>
              <th>レアリティ</th>
              <th>値段の目安</th>
            </tr>
          </thead>
          <tbody>
            {cards.map((c) => {
              const p = effectivePrice(c);
              return (
                <tr key={c.id}>
                  <th>{c.card_id ?? "—"}</th>
                  <td>
                    <Link href={href(c)}>{stripDisplaySuffix(c.name) || "（名称未入力）"}</Link>
                  </td>
                  <td>
                    {c.rarity}
                    {c.is_parallel ? " パラレル" : ""}
                  </td>
                  <td>{p != null ? `${yen(p)}（${sourceOf(c)}）` : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <h2>7. 新しい弾が出た直後の相場の動き方</h2>
      <p>
        新しい弾が出た直後は、まだ手に入れた人が少なく、出品も少ないので、値段は高めに付きやすくなります。
        その後、遊ぶ人が増えて出品がそろってくると、値段は落ち着いていくのが一般的です。
        一方で、MRやパラレル版のように枚数の少ないカードや、人気のキャラクターのカードは、高いまま続くこともあります。
      </p>
      <Point title="急がないカードはグラフを見ながら">
        すぐに使いたいカードでなければ、カードのページのグラフで値動きを見ながら、出品が増えて値段が落ち着くのを待つのも一つの方法です。
        値段の数字の意味は<Link href="/guide/how-to-read-prices">相場の見方</Link>で説明しています。
      </Point>

      <MoreGuides current={SLUG} />
    </article>
  );
}
