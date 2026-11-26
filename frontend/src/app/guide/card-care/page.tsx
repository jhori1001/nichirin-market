import type { Metadata } from "next";
import Link from "next/link";
import { guideBySlug } from "@/lib/guides";
import { SITE } from "@/lib/site";
import { Figure, GuideHead, MoreGuides, Point } from "@/components/GuideParts";

export const dynamic = "force-static";
const SLUG = "card-care";
const g = guideBySlug(SLUG)!;

export const metadata: Metadata = {
  title: `${g.title}｜${SITE.game}`,
  description: g.description,
  alternates: { canonical: `/guide/${SLUG}` },
};

/** スリーブ → ローダーの重ね方の図 */
function LayersDiagram() {
  const layer = (x: number, w: number, h: number, fill: string, stroke: string, label: string, sub: string, y0 = 40) => (
    <g>
      <rect x={x} y={y0 + (250 - h) / 2} width={w} height={h} rx="10" fill={fill} stroke={stroke} strokeWidth="3" />
      <text x={x + w / 2} y={300} fontSize="23" fontWeight="700" textAnchor="middle" fill="currentColor">{label}</text>
      <text x={x + w / 2} y={330} fontSize="19" textAnchor="middle" fill="currentColor" opacity="0.7">{sub}</text>
    </g>
  );
  return (
    <svg viewBox="0 0 640 345" width="100%" role="img" aria-label="カード、スリーブ、ローダーの順に重ねる図">
      {layer(30, 120, 174, "#e6e7ee", "#70737f", "カード", "そのまま")}
      <text x="175" y="170" fontSize="44" fill="#9aa0ad">→</text>
      {layer(215, 132, 186, "rgba(31,126,168,0.10)", "#1f7ea8", "スリーブ", "汚れ・擦れを防ぐ")}
      <rect x="227" y="72" width="108" height="158" rx="6" fill="#e6e7ee" opacity="0.8" />
      <text x="372" y="170" fontSize="44" fill="#9aa0ad">→</text>
      {layer(410, 160, 214, "rgba(31,138,84,0.10)", "#1f8a54", "ローダー", "折れ・曲がりを防ぐ")}
      <rect x="428" y="66" width="124" height="170" rx="8" fill="rgba(31,126,168,0.15)" stroke="#1f7ea8" strokeWidth="2" />
      <rect x="436" y="76" width="108" height="150" rx="6" fill="#e6e7ee" opacity="0.8" />
    </svg>
  );
}

/** 郵送するときの包み方 */
function ShippingDiagram() {
  const steps = ["スリーブに入れる", "ローダーに入れる", "口をテープで軽く留める", "厚紙ではさむ", "ビニール袋で包む", "封筒へ"];
  return (
    <svg viewBox="0 0 640 208" width="100%" role="img" aria-label="郵送するときの包み方の手順">
      {steps.map((s, i) => {
        const x = 10 + (i % 2) * 315, y = 10 + Math.floor(i / 2) * 66;
        return (
          <g key={s}>
            <rect x={x} y={y} width="305" height="56" rx="12" fill="#f2f3f7" stroke="#d4d6e0" strokeWidth="2" />
            <circle cx={x + 26} cy={y + 27} r="15" fill="#d63b4a" />
            <text x={x + 26} y={y + 33} fontSize="23" fontWeight="700" textAnchor="middle" fill="#fff">{i + 1}</text>
            <text x={x + 50} y={y + 33} fontSize="22" fontWeight="700" fill="currentColor">{s}</text>
          </g>
        );
      })}
    </svg>
  );
}

export default function Page() {
  return (
    <article className="doc guide">
      <GuideHead
        slug={SLUG}
        lead={
          <>
            せっかく手に入れたカードも、角が欠けたり反ったりすると、見た目が悪くなるだけでなく、あとで手放すときの値段も下がってしまいます。
            このページでは、ゲームで遊ぶとき・家で保管するとき・郵送するときに、カードをきれいに保つコツをまとめました。
          </>
        }
      />

      <h2>1. 基本は「スリーブ」と「ローダー」</h2>
      <p>
        カードを守る道具の基本は2つです。
        <strong>スリーブ</strong>はカードを1枚ずつ入れる薄い袋で、手の油や汚れ、ほかのカードとの擦れを防ぎます。
        <strong>ローダー</strong>は硬いプラスチックのケースで、折れや曲がりを防ぎます。
        大事なカードは、スリーブに入れてからローダーに入れる「二重」にするのがおすすめです。
      </p>
      <Figure caption="大事なカードは、スリーブ → ローダーの順に重ねて入れます。スリーブだけでもあるのとないのとでは大違いです。">
        <LayersDiagram />
      </Figure>
      <p>
        スリーブには、カードの大きさにぴったり合うものを選びます。
        大きすぎると中でカードが動いて角が擦れ、小さすぎると入れるときにカードを曲げてしまいます。
        ローダーに入れるときは、スリーブの口を下にして入れると、ほこりが入りにくくなります。
      </p>

      <h2>2. 遊ぶときに気をつけること</h2>
      <ul>
        <li>カードを触る前に手を洗い、手が乾いてから触る</li>
        <li>飲み物や食べ物のそばにカードを置かない</li>
        <li>カードを机の上で強くこすったり、端を持って曲げたりしない</li>
        <li>遊び終わったら、出しっぱなしにせず、すぐにケースやバインダーへしまう</li>
      </ul>

      <h2>3. 家での保管</h2>
      <p>
        たくさんのカードは、<strong>バインダー</strong>（ポケットの付いたファイル）や、カード用の箱にまとめると整理しやすくなります。
        バインダーは、ポケットに1枚ずつ入れられて、ページをめくって一覧できるのが便利です。
        パラレル版など特に大事なカードは、ローダーに入れたうえで箱に立てて保管すると安心です。
      </p>
      <Point title="湿気・日光・熱に気をつける" tone="warn">
        カードは紙でできているので、湿気を吸うと反ります。お風呂場や窓ぎわ、床に近い場所は避けましょう。
        直射日光に当てると色があせることがあります。夏の車の中など、熱くなる場所に置きっぱなしにするのもやめましょう。
        押し入れなどにしまうときは、乾燥剤を一緒に入れておくと湿気を防げます。
      </Point>

      <h2>4. 郵送するとき（フリマで送る・受け取るとき）</h2>
      <p>
        フリマで手放すときや、友だちに送るときは、配達の途中で曲がったり濡れたりしないように包みます。
        受け取る側としても、出品の説明に包み方が書かれているかを見ておくと安心です。
      </p>
      <Figure caption="郵送するときの包み方の一例。厚紙ではさむと、封筒ごと曲げられても折れにくくなります。">
        <ShippingDiagram />
      </Figure>
      <p>
        ローダーの口を留めるテープは、はがすときにカードやスリーブを傷めないよう、少しだけにします。
        カードに直接テープを貼るのはやめましょう。
      </p>

      <h2>まとめ</h2>
      <ul>
        <li>大事なカードは、スリーブ → ローダーの二重で守る</li>
        <li>触る前に手を洗う。飲み物のそばに置かない</li>
        <li>湿気・直射日光・熱をさける</li>
        <li>送るときは、厚紙ではさんでビニールで包む</li>
      </ul>
      <p>
        きれいに保ったカードは、自分で眺めても気持ちがよく、デッキを組み直すときにも気持ちよく使えます。
        カードの状態の見方は<Link href="/guide/buying-checklist">フリマでカードを買う前のチェックリスト</Link>でも説明しています。
      </p>

      <MoreGuides current={SLUG} />
    </article>
  );
}
