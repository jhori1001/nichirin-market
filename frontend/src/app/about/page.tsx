import type { Metadata } from "next";
import { SITE } from "@/lib/site";

export const metadata: Metadata = {
  title: `運営者情報 | ${SITE.name}`,
  description: `${SITE.name} の運営者情報と、サイトの目的・データの取得元について。`,
};

export default function AboutPage() {
  return (
    <article className="doc">
      <h1>運営者情報</h1>

      <dl className="doc-kv">
        <dt>サイト名</dt>
        <dd>{SITE.name}</dd>

        <dt>運営者</dt>
        <dd>{SITE.owner}</dd>

        <dt>お問い合わせ</dt>
        <dd>
          {SITE.email ? (
            <a href={`mailto:${SITE.email}`}>{SITE.email}</a>
          ) : (
            <span className="doc-pending">準備中</span>
          )}
        </dd>

        <dt>開設</dt>
        <dd>2026年</dd>
      </dl>

      <h2>当サイトについて</h2>
      <p>
        当サイトは、KONAMI様より提供されている「{SITE.game}」の発展を目的としております。
      </p>
      <p>
        <a href={SITE.officialUrl} target="_blank" rel="noreferrer">
          {SITE.officialUrl}
        </a>
      </p>
      <p>
        当サイトの内容は正確な情報を掲載できるよう努めておりますが、
        情報の正確性・信頼性を保証するものではありません。
        情報に誤りがあった場合は
        {SITE.email ? (
          <>
            <a href={`mailto:${SITE.email}`}>{SITE.email}</a> よりご連絡ください。
          </>
        ) : (
          "お問い合わせ先までご連絡ください。"
        )}
      </p>
      <p>
        カードを売買する場ではありません。査定や買取は行っていません。
      </p>

      <h2>データの取得元</h2>
      <p>掲載している情報は、次の公開情報をもとに自動で集計しています。</p>
      <ul>
        {SITE.sources.map((source) => (
          <li key={source.name}>
            <strong>{source.name}</strong> … {source.what}
          </li>
        ))}
      </ul>
      <p>
        取得は1日1回に限り、各サイトの robots.txt で許可されている範囲でのみ行っています。
        取得を禁止されている経路は利用していません。
      </p>

      <h2>価格について</h2>
      <p>
        「取引価格」は、実際に売れた出品の価格から算出しています。販売中の出品価格は、
        売れ残っているものほど高い傾向があるため、取引価格とは分けて表示しています。
      </p>
      <ul>
        <li>単品として売れた取引だけを使い、カードの状態ごとに分けて集計しています</li>
        <li>何件の取引をもとにした数字かを、各ページに表示しています</li>
      </ul>
      <p>
        取引件数が少ないカードでは、数字が実勢と離れることがあります。
        件数を確認したうえで、参考としてご利用ください。
      </p>

      <h2>非公式サイトです</h2>
      <p>
        当サイトは個人が趣味で運営しているもので、
        カードの発行元・出版社・販売店その他の権利者とは一切関係ありません。
        各社へのお問い合わせはご遠慮ください。
      </p>
    </article>
  );
}
