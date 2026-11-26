import type { Metadata } from "next";
import Link from "next/link";
import { fetchAllCards } from "@/lib/api";
import { guideBySlug } from "@/lib/guides";
import { SITE } from "@/lib/site";
import { CardPic, Figure, GuideHead, MoreGuides, Point } from "@/components/GuideParts";

export const dynamic = "force-static";
const SLUG = "how-to-read-prices";
const g = guideBySlug(SLUG)!;

export const metadata: Metadata = {
  title: `${g.title}｜${SITE.game}`,
  description: g.description,
  alternates: { canonical: `/guide/${SLUG}` },
};

const yen = (n: number) => `${n.toLocaleString("ja-JP")}円`;

/** 出品数が少ないと、1件の高い出品で平均が大きく動くことを見せる図 */
function FewListingsChart() {
  const few = [7800, 8200, 16000];
  const many = [7800, 8000, 8200, 8300, 8500, 8600, 8800, 9000, 9200, 16000];
  const avg = (a: number[]) => Math.round(a.reduce((x, y) => x + y, 0) / a.length / 10) * 10;
  const W = 640, H = 250, L = 30, R = W - 20;
  const X = (v: number) => L + ((v - 7000) / 10000) * (R - L);
  const row = (y: number, arr: number[], label: string) => (
    <g>
      <text x={L} y={y - 34} fontSize="22" fontWeight="700" fill="currentColor">{label}</text>
      <line x1={L} x2={R} y1={y} y2={y} stroke="#d4d6e0" strokeWidth="2" />
      {arr.map((v, i) => (
        <circle key={i} cx={X(v)} cy={y} r="8" fill={v > 12000 ? "#d63b4a" : "#1f7ea8"} opacity="0.85" />
      ))}
      <line x1={X(avg(arr))} x2={X(avg(arr))} y1={y - 22} y2={y + 22} stroke="#1c1d22" strokeWidth="3" />
      <text x={X(avg(arr))} y={y + 42} fontSize="20" fontWeight="700" textAnchor="middle" fill="currentColor">平均 {yen(avg(arr))}</text>
    </g>
  );
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="出品3件と10件で、1件の高値が平均に与える影響の比較">
      {row(80, few, `出品 ${few.length}件`)}
      {row(195, many, `出品 ${many.length}件`)}
    </svg>
  );
}

export default async function Page() {
  // 例に使うカード: フリマの相場が出ているカードのうち、出品がいちばん多いもの（毎晩の書き出しで選び直す）
  const res = await fetchAllCards({ sort: "card_id" });
  const priced = res.ok ? res.data.filter((c) => c.display_price != null && c.display_basis === "asking") : [];
  const ex = priced.sort((a, b) => (b.asking_count ?? 0) - (a.asking_count ?? 0))[0];
  const exName = ex ? `${ex.name}（${[ex.rarity, ex.is_parallel ? "パラレル" : null, ex.card_id].filter(Boolean).join(" ")}）` : "";

  return (
    <article className="doc guide">
      <GuideHead
        slug={SLUG}
        lead={
          <>
            カードのページには、いくつかの数字が並んでいます。どれも「このカードはいまどのくらいで出回っているか」を知るための参考値ですが、
            何を数えた数字なのかを知っておくと、高すぎる値段で買ってしまうことを防げます。このページでは、それぞれの数字の意味と、見るときのコツを説明します。
          </>
        }
      />

      <h2>1. 「販売中の平均」は、いま出品されている値段の平均</h2>
      <p>
        見出しの大きな金額は、Yahoo!フリマで<strong>いま販売中になっている出品の値段の平均</strong>です。
        1日に1回、そのカードの出品を集めて計算し直しています。
      </p>
      <p>
        出品の値段は、売る人が「この値段で売れたらいいな」と付けた<strong>希望の値段</strong>です。
        実際に売れた値段ではないので、売れる値段より少し高めに出ることが多いです。
        「この値段なら必ず買える」「この値段で必ず売れる」という数字ではない点に気をつけてください。
      </p>
      {ex ? (
        <Figure
          caption={
            <>
              例: {exName}。このページを作り直した日（毎晩更新）の時点で、販売中の平均は {yen(ex.display_price!)}、もとにした出品は {ex.asking_count ?? 0}件です。
              <Link href={`/cards/${encodeURIComponent(ex.card_id ?? ex.konami_image_key)}`}>このカードのページ</Link>で、毎日の数字とグラフを見られます。
            </>
          }
        >
          <div className="guide-example">
            <CardPic imageKey={ex.konami_image_key} alt={exName} width={140} />
            <dl className="doc-kv">
              <dt>販売中の平均</dt>
              <dd>{yen(ex.display_price!)}</dd>
              <dt>出品数</dt>
              <dd>{ex.asking_count ?? 0}件</dd>
              {ex.shop_price ? (
                <>
                  <dt>ショップ参考価格</dt>
                  <dd>{yen(ex.shop_price.price)}</dd>
                </>
              ) : null}
            </dl>
          </div>
        </Figure>
      ) : null}

      <h2>2. 「出品数」をかならず一緒に見る</h2>
      <p>
        平均の値段は、もとにした出品の数が少ないほど、1件の出品に大きく引っぱられます。
        たとえば同じカードに、ほかより極端に高い出品が1件だけまざっていたとします。
        出品が3件しかないときと10件あるときでは、平均の動き方がまったく違います。
      </p>
      <Figure caption="赤い点が、ほかより極端に高い出品。出品が3件だと平均は大きく上がりますが、10件あると影響は小さくなります（数字は説明のための例です）。">
        <FewListingsChart />
      </Figure>
      <p>
        そのため当サイトでは、出品が少ない日は平均を出さないことがあります。
        また、セット売りやまとめ売り、別のカードとの取り違えなど、そのカード1枚の値段とは言えない出品は、計算に入れないようにしています。
        それでも出品数が少ないカードの数字は、実際の相場と離れることがあります。
        <strong>出品数が少ないときは「だいたいこのくらい」</strong>くらいに受け取ってください。
      </p>

      <h2>3. 美品・傷あり・すべての切り替え</h2>
      <p>
        金額の上にある「美品」「傷あり」「すべて」は、出品されているカードの状態で分けた平均です。
        同じカードでも、傷のあるものは安く、きれいなものは高く出品される傾向があります。
        状態にこだわらないなら「すべて」、コレクションとしてきれいなものが欲しいなら「美品」を見るのがおすすめです。
      </p>
      <Point title="ポイント">
        状態の分け方は、出品のタイトルや説明に書かれた言葉をもとにしています。
        実際の状態は、買う前に出品の写真でかならず確かめてください。
        確かめ方は<Link href="/guide/buying-checklist">フリマでカードを買う前のチェックリスト</Link>にまとめています。
      </Point>

      <h2>4. 7日間・30日間の値動きとグラフ</h2>
      <p>
        「7日間」「30日間」は、その日数前の販売中の平均と比べて、どれだけ上がったか・下がったかです。
        新しい弾が出た直後や、大会・イベントの前後は値段が大きく動きやすく、少し時間がたつと落ち着くこともよくあります。
      </p>
      <p>
        欲しいカードがあるときは、その日の数字だけで決めずに、グラフで<strong>ここ数週間の流れ</strong>を見てみてください。
        一時的に高くなっているだけなのか、ずっと同じくらいなのかが分かります。
        気になるカードは<Link href="/mylist">マイリスト</Link>に入れておくと、あとでまとめて見返せます。
      </p>

      <h2>5. ショップ参考価格は「お店の値札」</h2>
      <p>
        「ショップ参考価格」は、カードショップの通販サイトに出ている販売価格です。在庫の数もあわせて出しています。
        フリマの出品とは違い、お店が付けた値札なので、状態の確かさや届くまでの安心感のぶん、フリマより高めのこともあります。
        フリマの相場とは混ぜずに、別の数字として見てください。
      </p>

      <h2>6. 「相場の根拠」で、もとの出品を自分の目で確かめる</h2>
      <p>
        カードのページの下にある「出品・取引の内訳」には、計算のもとにした出品の一覧があります。
        「販売中」「売却済み」「取消」の種類と、日付・状態・値段・出品のタイトルが並んでいるので、
        数字がおかしいと感じたときは、ここで1件ずつ確かめられます。
        「売却済み」は実際に売れた出品なので、販売中の平均より実際の取引に近い目安になります。
      </p>

      <h2>まとめ</h2>
      <ul>
        <li>見出しの金額は「いま販売中の出品の平均」。売れる値段より高めに出やすい</li>
        <li>出品数が少ないときは、数字がぶれやすい</li>
        <li>状態（美品・傷あり）で値段は変わる。写真で確かめる</li>
        <li>1日の数字より、グラフの流れを見る</li>
        <li>ショップ参考価格は、お店の値札として別に見る</li>
      </ul>

      <MoreGuides current={SLUG} />
    </article>
  );
}
