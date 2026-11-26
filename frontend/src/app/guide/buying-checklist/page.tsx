import type { Metadata } from "next";
import Link from "next/link";
import { fetchAllCards } from "@/lib/api";
import { guideBySlug } from "@/lib/guides";
import { SITE } from "@/lib/site";
import { CardPic, Figure, GuideHead, MoreGuides, Point } from "@/components/GuideParts";

export const dynamic = "force-static";
const SLUG = "buying-checklist";
const g = guideBySlug(SLUG)!;

export const metadata: Metadata = {
  title: `${g.title}｜${SITE.game}`,
  description: g.description,
  alternates: { canonical: `/guide/${SLUG}` },
};

/** カードの状態で見るところ（角・ふち・表面・反り）の図 */
function ConditionDiagram() {
  return (
    <svg viewBox="0 0 640 330" width="100%" role="img" aria-label="カードの状態で確かめる場所：角、ふち、表面、反り">
      <rect x="40" y="30" width="190" height="276" rx="12" fill="#f2f3f7" stroke="#1c1d22" strokeWidth="3" />
      <rect x="60" y="52" width="150" height="150" rx="6" fill="#e6e7ee" />
      <rect x="60" y="214" width="150" height="16" rx="4" fill="#e6e7ee" />
      <rect x="60" y="238" width="110" height="12" rx="4" fill="#e6e7ee" />
      {/* 角 */}
      <circle cx="40" cy="30" r="20" fill="none" stroke="#d63b4a" strokeWidth="4" />
      <circle cx="230" cy="306" r="20" fill="none" stroke="#d63b4a" strokeWidth="4" />
      {/* ふち */}
      <line x1="232" y1="70" x2="232" y2="180" stroke="#b57d0a" strokeWidth="7" strokeLinecap="round" />
      {/* 表面の傷 */}
      <line x1="90" y1="90" x2="170" y2="150" stroke="#1f7ea8" strokeWidth="3" strokeDasharray="6 5" />
      {/* 反り（横から見た図） */}
      <path d="M300 280 Q 400 250 500 280" fill="none" stroke="#1f8a54" strokeWidth="6" strokeLinecap="round" />
      <text x="400" y="310" fontSize="20" textAnchor="middle" fill="currentColor">横から見たところ</text>
      <g fontSize="25" fontWeight="700" fill="currentColor">
        <circle cx="300" cy="62" r="9" fill="#d63b4a" /><text x="318" y="68">角の欠け</text>
        <circle cx="300" cy="112" r="9" fill="#b57d0a" /><text x="318" y="118">ふちの欠け</text>
        <circle cx="300" cy="162" r="9" fill="#1f7ea8" /><text x="318" y="168">表面の傷</text>
        <circle cx="300" cy="212" r="9" fill="#1f8a54" /><text x="318" y="218">反り</text>
      </g>
    </svg>
  );
}

export default async function Page() {
  // パラレル版の例: フリマの相場が出ているパラレルのうち、出品がいちばん多いもの
  const res = await fetchAllCards({ sort: "card_id" });
  const par = res.ok
    ? res.data.filter((c) => c.is_parallel && c.display_price != null).sort((a, b) => (b.asking_count ?? 0) - (a.asking_count ?? 0))[0]
    : undefined;
  const normal = par && res.ok ? res.data.find((c) => !c.is_parallel && c.name === par.name && c.rarity === par.rarity) : undefined;

  return (
    <article className="doc guide">
      <GuideHead
        slug={SLUG}
        lead={
          <>
            フリマは、お店にはもう無いカードや、少し安いカードが見つかる便利な場所です。
            そのぶん、届いてみたら思っていたカードと違った、状態が写真より悪かった、ということも起こります。
            ここでは、フリマでカードを買う前に確かめたいことを、順番にまとめました。
          </>
        }
      />

      <h2>1. 型番・レアリティ・パラレルかどうか</h2>
      <p>
        まず、出品されているのが<strong>本当に欲しいカードか</strong>を確かめます。
        同じキャラクターでも、弾やレアリティが違うカードがいくつもあります。
        出品のタイトルに書かれた型番（例: A01-008）やレアリティ（C・R・SR・UR など）を、欲しいカードと見比べてください。
      </p>
      <p>
        特に気をつけたいのが<strong>パラレル版</strong>です。通常版と同じキャラクターでも、パラレル版は値段が大きく違うことがあります。
        フリマのタイトルでは「パラレル」「UR＊」のように書かれることが多いですが、書き方は出品者によってまちまちです。
        タイトルだけでなく、写真でカードそのものを確かめるのがいちばん確実です。
      </p>
      {par ? (
        <Figure
          caption={
            <>
              {normal ? "左が通常版、右がパラレル版" : "パラレル版の例"}：{par.name}（{par.rarity}）。
              同じキャラクターでも別のカードとして相場が付きます。
              <Link href={`/cards/${encodeURIComponent(par.card_id ?? par.konami_image_key)}`}>パラレル版の相場</Link>
              {normal ? (
                <>
                  ／<Link href={`/cards/${encodeURIComponent(normal.card_id ?? normal.konami_image_key)}`}>通常版のページ</Link>
                </>
              ) : null}
            </>
          }
        >
          <div className="guide-cards">
            {normal ? <CardPic imageKey={normal.konami_image_key} alt={`${normal.name}（通常版）`} width={130} /> : null}
            <CardPic imageKey={par.konami_image_key} alt={`${par.name}（パラレル版）`} width={130} />
          </div>
        </Figure>
      ) : null}

      <h2>2. 写真でカードの状態を見る</h2>
      <p>
        カードの値段は、状態でかなり変わります。出品の写真を拡大して、次の4か所を見てください。
        表だけでなく<strong>裏面の写真</strong>もあるかを確かめ、無ければ買う前にお願いしてみるのも一つの方法です。
      </p>
      <Figure caption="状態を確かめる4か所。角とふちの白い欠けは、写真を拡大すると見つけやすくなります。">
        <ConditionDiagram />
      </Figure>
      <ul>
        <li><strong>角</strong>：白く欠けていたり、つぶれて丸くなっていたりしないか</li>
        <li><strong>ふち</strong>：まわりに白い欠けやささくれがないか</li>
        <li><strong>表面</strong>：線のような傷や押し跡がないか。光が反射している写真だと見つけやすい</li>
        <li><strong>反り</strong>：横から見て曲がっていないか。湿気で反ることがある</li>
      </ul>
      <p>
        「美品」「傷なし」と書かれていても、人によって基準は違います。説明の言葉より、写真を信じるようにしましょう。
      </p>

      <h2>3. 値段を相場と比べる</h2>
      <p>
        値段が高すぎないかは、当サイトのカードのページで確かめられます。
        見出しの「販売中の平均」は出品の希望の値段の平均なので、実際に売れている値段は少し下のことが多いです。
        カードのページの「出品・取引の内訳」で、最近「売却済み」になった出品の値段も見ておくと安心です。
        数字の読み方は<Link href="/guide/how-to-read-prices">相場の見方</Link>で説明しています。
      </p>
      <Point title="安すぎる出品にも注意" tone="warn">
        相場よりずっと安い出品は、状態が悪い、別のカード、まとめ売りの1枚分ではない、などの理由があることがあります。
        また、フリマの外で取引しようと誘ってくる相手とはやり取りしないでください。トラブルのときにフリマの補償が受けられなくなります。
      </Point>

      <h2>4. セット・まとめ売りかどうか</h2>
      <p>
        「セット」「まとめ」「○枚」と書かれた出品は、欲しいカード1枚の値段ではありません。
        1枚あたりにするといくらになるのか、ほかに入っているカードは本当に必要かを考えてから選びましょう。
        当サイトの相場も、こうしたまとめ売りは計算に入れないようにしています。
      </p>

      <h2>5. 送料と包み方</h2>
      <p>
        「送料込み」か「着払い」かで、払う金額が変わります。
        また、カードは折れや水ぬれに弱いので、説明に「スリーブ・硬いケース（ローダー）に入れて発送」などと書かれているかも見ておきましょう。
        封筒だけで届くと、配達の途中で曲がってしまうことがあります。
      </p>

      <h2>6. 出品者の評価</h2>
      <p>
        出品者の評価の数と、悪い評価の内容も確かめましょう。
        「写真と状態が違った」「発送が遅い」などの評価が続いている出品者は避けるのが安心です。
      </p>

      <h2>7. 届いたら、すぐに確かめる</h2>
      <p>
        カードが届いたら、評価をする前に、写真と同じカードか、状態が説明どおりかをすぐに確かめてください。
        問題があれば、評価の前に取引の画面から出品者に連絡します。評価をすると取引が終わってしまい、相談しにくくなります。
      </p>

      <h2>チェックリスト</h2>
      <ul className="guide-check">
        <li>型番・レアリティ・パラレルかどうかが、欲しいカードと同じ</li>
        <li>表と裏の写真がある。角・ふち・表面・反りに気になるところがない</li>
        <li>値段を、当サイトの相場と最近の売却済みの値段で比べた</li>
        <li>セット・まとめ売りではない（または1枚あたりの値段で考えた）</li>
        <li>送料と、スリーブ・ローダーでの発送を確かめた</li>
        <li>出品者の評価を確かめた</li>
      </ul>

      <MoreGuides current={SLUG} />
    </article>
  );
}
