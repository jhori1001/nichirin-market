import Link from "next/link";
import type { CardSummary } from "@/lib/types";
import { effectivePrice } from "@/lib/effectivePrice";
import { dayLabel, pickCondition, stripDisplaySuffix } from "@/lib/format";
import { SITE } from "@/lib/site";

/**
 * カードのページの「このカードについて」（2026-12-05〜）。
 *
 * AdSense の審査に2回「有用性の低いコンテンツ」で落ちた。カードのページが数字と
 * ボタンばかりで、文章で読める説明がほとんど無かったため、そのカード自身のデータ
 * （弾・レアリティ・同じキャラの別カード・相場・出品数・弾の中での順位）から、
 * カードごとに違う説明文を組み立てる。決まり文句の繰り返しにならないよう、
 * 当てはまる事実だけを文にする。データは毎晩の書き出しで作り直される。
 */

const yen = (n: number) => `${Math.round(n).toLocaleString("ja-JP")}円`;
const signed = (n: number) => `${n >= 0 ? "+" : "−"}${Math.abs(Math.round(n)).toLocaleString("ja-JP")}円`;

const RARITY_NOTE: Record<string, string> = {
  MR: "MRは3弾から加わった、いちばん上のレアリティです。1弾・2弾には無く、3弾では1枚だけ収録されています。",
  UR: "URは各弾の目玉になる高レアリティで、キャラクターを大きく描いた迫力のある絵柄が使われています。",
  SR: "SRはURに次ぐレアリティで、URと同じキャラクターが別の絵柄で収録されていることが多いです。",
  R: "Rはゲームでよく使われる中くらいのレアリティで、出品は単品よりもまとめ売りに入っていることが多いです。",
  C: "Cはいちばん手に入りやすいレアリティで、単品の出品はあまり多くありません。",
  PR: "PR（プロモーションカード）は、キャンペーンや雑誌の付録などで配られた非売品のカードです。",
};

function kindLabel(c: CardSummary): string {
  const parts = [c.series ?? "プロモ", c.rarity ?? ""];
  if (c.is_parallel) parts.push("パラレル");
  return parts.filter(Boolean).join(" ");
}

export function CardAbout({ card, all }: { card: CardSummary; all: CardSummary[] }) {
  const name = stripDisplaySuffix(card.name) || "このカード";
  const typeWord = card.card_type === "support" ? "サポートカード" : "バトルカード";
  const sentences: string[][] = [];

  // 1. どんなカードか
  const intro: string[] = [];
  intro.push(
    `${name}${card.card_id ? `（${card.card_id}）` : ""}は、${SITE.game}の` +
      `${card.series ? `${card.series}に収録された` : ""}${card.rarity ?? ""}${card.is_parallel ? "パラレル" : ""}の${typeWord}です。`,
  );
  if (card.battle_type) intro.push(`バトルタイプは「${card.battle_type}」です。`);
  if (card.is_parallel) {
    intro.push("右下のレアリティ表記に「＊」が付いたパラレル版で、同じ番号帯の通常版とは別のカードとして数えています。");
  } else if (card.rarity && RARITY_NOTE[card.rarity]) {
    intro.push(RARITY_NOTE[card.rarity]);
  }
  sentences.push(intro);

  // 2. 同じキャラクターの別のカード
  const same = all.filter(
    (c) => c.id !== card.id && stripDisplaySuffix(c.name) === name && c.card_type === card.card_type,
  );
  if (same.length > 0) {
    const s: string[] = [];
    const kinds = same.map(kindLabel);
    s.push(`同じ「${name}」の${typeWord}は、ほかに${same.length}種類あります（${kinds.slice(0, 6).join("・")}${kinds.length > 6 ? " など" : ""}）。`);
    if (card.card_id) {
      s.push(
        `フリマの出品は名前だけでは見分けがつかないことが多いので、番号（${card.card_id}）や` +
          `「${card.series ?? "プロモ"}」${card.is_parallel ? "・「パラレル」" : ""}の表記、写真の絵柄で確かめてください。`,
      );
    }
    // パラレルと通常版の値段の差（同じ弾・同じレアリティ）
    const pair = same.find(
      (c) => c.series === card.series && c.rarity === card.rarity && c.is_parallel !== card.is_parallel,
    );
    const mine = effectivePrice(card);
    const theirs = pair ? effectivePrice(pair) : null;
    if (pair && mine != null && theirs != null) {
      const [p, n] = card.is_parallel ? [mine, theirs] : [theirs, mine];
      s.push(
        `いまの目安では、パラレル版が${yen(p)}、通常版（${(card.is_parallel ? pair : card).card_id}）が${yen(n)}で、` +
          (p > n ? `パラレル版のほうが${yen(p - n)}高くなっています。` : "パラレル版との差はほとんどありません。"),
      );
    }
    sentences.push(s);
  }

  // 3. いまの相場
  const all_ = pickCondition(card.conditions, "all");
  const price: string[] = [];
  const asOf = card.price_date ? `${dayLabel(card.price_date)}時点で、` : "";
  if (card.display_price != null && card.display_basis === "asking") {
    price.push(
      `${asOf}フリマで販売中の平均（美品・傷ありをあわせた数字）は${yen(card.display_price)}です` +
        `${card.asking_count ? `（出品${card.asking_count}件${card.lowest_asking_price ? `、最安${yen(card.lowest_asking_price)}` : ""}）` : ""}。`,
    );
  } else if (card.display_price != null && card.display_basis === "sold") {
    price.push(
      `販売中の出品が少ないため、最近売れた価格の平均（${yen(card.display_price)}` +
        `${card.display_date ? `、${dayLabel(card.display_date)}時点` : ""}）を相場の目安にしています。`,
    );
  } else if (card.shop_price) {
    price.push(
      `フリマにはまだ相場を出せるだけの出品が無く、販売中の平均は出ていません。` +
        `カードショップの参考価格は${yen(card.shop_price.price)}です` +
        `${card.shop_price.stock != null ? `（在庫${card.shop_price.stock}）` : ""}。`,
    );
  } else {
    price.push("まだフリマの出品やカードショップの値段が見つかっていません。見つかり次第、毎晩の更新で相場を出します。");
  }
  const d7 = all_?.change_7d_amount ?? null;
  const d30 = all_?.change_30d_amount ?? null;
  if (d7 != null || d30 != null) {
    const parts = [d7 != null ? `7日間で${signed(d7)}` : null, d30 != null ? `30日間で${signed(d30)}` : null].filter(Boolean);
    price.push(`販売中の平均は、${parts.join("、")}動いています。`);
  }
  // 弾の中での順位
  if (card.series) {
    const ranked = all
      .filter((c) => c.series === card.series)
      .map((c) => ({ c, p: effectivePrice(c) }))
      .filter((x): x is { c: CardSummary; p: number } => x.p != null)
      .sort((a, b) => b.p - a.p);
    const pos = ranked.findIndex((x) => x.c.id === card.id);
    if (pos >= 0 && ranked.length >= 5) {
      price.push(`${card.series}の中では、値段の目安が高い順に${ranked.length}枚中${pos + 1}位です。`);
    }
  }
  sentences.push(price);

  // 4. 買うときのひとこと（値段の帯で変える）
  const p = effectivePrice(card);
  const tip: string[] = [];
  if (p != null && p >= 3000) {
    tip.push(
      "値段が高めのカードなので、買う前に表面の傷・角の白欠け・反りを出品写真で確かめ、" +
        "届いたらすぐスリーブとローダーに入れるのがおすすめです。",
    );
  } else if (card.rarity === "C" || card.rarity === "R") {
    tip.push("単品で探すより、同じ弾のまとめ売りから探したほうが安く手に入ることがあります。");
  } else {
    tip.push("出品によって状態の書き方がまちまちなので、「美品」「傷あり」の別も見て選んでください。");
  }
  sentences.push(tip);

  return (
    // 最初は閉じておき、押したら開く（2026-12-05、ユーザー指示「常時開いておくと見にくい」）。
    // 閉じていても文章はページの中にあるので、検索エンジンや審査からは読める
    <details className="card-about">
      <summary>
        <h2 className="section-title">このカードについて</h2>
        <span className="card-about-hint">タップで開く</span>
      </summary>
      {sentences.map((s, i) => (
        <p key={i}>{s.join("")}</p>
      ))}
      <p className="card-about-links">
        数字の読み方は<Link href="/guide/how-to-read-prices">相場の見方</Link>、
        買う前の確認は<Link href="/guide/buying-checklist">フリマで買う前のチェックリスト</Link>にまとめています。
        {card.series ? (
          <>
            {" "}
            <Link href={`/cards?series=${encodeURIComponent(card.series)}`}>{card.series}のカード一覧</Link>も見られます。
          </>
        ) : null}
      </p>
    </details>
  );
}
