import Link from "next/link";
import type { ReactNode } from "react";
import type { PostBlock, PostCardRow } from "@/lib/columnPosts";
import { yen } from "@/lib/format";
import { PostChart } from "@/components/PostChart";

/**
 * 日付つきコラム記事の本文（JSON のブロックを画面にする）。
 * 2026-12-12〜 見た目をトレカ攻略サイトの記事に寄せた（ユーザー指示「なんかダサい、こんな感じにして」）:
 * 目次・帯の見出し・「この記事のポイント」の箱・大きい絵のランキング（1〜3位は王冠）・色つきの表。
 * 文の中では **太字** と [文字](/cards/…) のリンクだけ使える（サイトの中へのリンクだけ。外へのリンクは文字のまま出す）。
 */
export function Inline({ text }: { text: string }) {
  const out: ReactNode[] = [];
  const re = /\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    if (m[1] !== undefined) out.push(<strong key={i++}>{m[1]}</strong>);
    else if (m[3].startsWith("/")) out.push(<Link key={i++} href={m[3]}>{m[2]}</Link>);
    else out.push(m[2]);
    last = re.lastIndex;
  }
  if (last < text.length) out.push(text.slice(last));
  return <>{out}</>;
}

export const cardHref = (code: string) => `/cards/${encodeURIComponent(code)}`;
export const cardImg = (img: string) => `/img/cards/${encodeURIComponent(img)}/front-thumb.webp`;

/** 見出しのアンカー（目次から飛ぶ先） */
export const headId = (i: number) => `sec-${i + 1}`;

/** 目次（h2 だけ。「この記事のポイント」は箱にするので入れない） */
export function PostToc({ blocks }: { blocks: PostBlock[] }) {
  const heads = blocks
    .map((b, i) => ({ b, i }))
    .filter(({ b }) => b.type === "h2" && !isSummary(b.text));
  if (heads.length < 3) return null;
  return (
    <nav className="post-toc" aria-label="目次">
      <p className="post-toc-title">目次</p>
      <ol>
        {heads.map(({ b, i }) => (
          <li key={i}>
            <a href={`#${headId(i)}`}>{(b as { text: string }).text}</a>
          </li>
        ))}
      </ol>
    </nav>
  );
}

const isSummary = (t: string) => /この記事のポイント|まとめると|結論/.test(t) && t.length <= 14;

export function RankList({ rows, noteLabel }: { rows: PostCardRow[]; noteLabel?: string }) {
  return (
    <ol className={`post-rank${rows.length === 1 ? " is-single" : ""}`}>
      {rows.map((r, i) => {
        const top = i < 3 && rows.length > 1 ? ` is-top is-${i + 1}` : rows.length === 1 ? " is-top" : "";
        return (
          <li key={r.code + i} className={`post-rank-item${top}`}>
            <Link href={cardHref(r.code)} className="post-rank-link">
              <span className="post-rank-no">
                {i < 3 ? <span aria-hidden="true" className="post-rank-crown">♛</span> : null}
                {i + 1}
                <small>位</small>
              </span>
              <span className={`post-rank-pic${r.wide ? " is-wide" : ""}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={cardImg(r.img)} alt={r.name} loading="lazy" />
              </span>
              <span className="post-rank-body">
                <span className="post-rank-tags">
                  <span className={`post-tag post-tag-${r.rarity.toLowerCase()}`}>{r.rarity}</span>
                  {r.parallel ? <span className="post-tag post-tag-p">パラレル</span> : null}
                </span>
                <strong className="post-rank-name">{r.name}</strong>
                {r.idol ? <span className="post-rank-idol">{r.idol}</span> : null}
                <span className="post-rank-price">
                  {r.price ? yen(r.price) : "—"}
                  {r.count ? <small>出品{r.count}件</small> : null}
                </span>
                {r.note ? (
                  <span className={`post-rank-note${r.tone ? ` is-${r.tone}` : ""}`}>
                    {noteLabel ? <em>{noteLabel}</em> : null}
                    {r.note}
                  </span>
                ) : null}
              </span>
            </Link>
          </li>
        );
      })}
    </ol>
  );
}

export function PostBody({ blocks }: { blocks: PostBlock[] }) {
  const out: ReactNode[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    switch (b.type) {
      case "h2": {
        // 「この記事のポイント」＋次の箇条書きは、見出しにせず箱にする
        const next = blocks[i + 1];
        if (isSummary(b.text) && next && next.type === "ul") {
          out.push(
            <section key={i} className="post-summary">
              <p className="post-summary-title">{b.text}</p>
              <ul>{next.items.map((t, j) => <li key={j}><Inline text={t} /></li>)}</ul>
            </section>,
          );
          i++;
          break;
        }
        out.push(<h2 key={i} id={headId(i)} className="post-h2">{b.text}</h2>);
        break;
      }
      case "h3":
        out.push(<h3 key={i} className="post-h3">{b.text}</h3>);
        break;
      case "p":
        out.push(<p key={i}><Inline text={b.text} /></p>);
        break;
      case "ul":
      case "ol": {
        const items = b.items.map((t, j) => <li key={j}><Inline text={t} /></li>);
        out.push(b.type === "ul" ? <ul key={i} className="post-list">{items}</ul> : <ol key={i} className="post-list">{items}</ol>);
        break;
      }
      case "cards":
        out.push(
          <figure key={i} className="post-figure">
            {b.caption ? <figcaption>{b.caption}</figcaption> : null}
            <RankList rows={b.rows} noteLabel={b.noteLabel} />
          </figure>,
        );
        break;
      case "table":
        out.push(
          <div key={i} className="post-table-wrap">
            <table className="post-table">
              {b.caption ? <caption>{b.caption}</caption> : null}
              <thead><tr>{b.head.map((h, j) => <th key={j}>{h}</th>)}</tr></thead>
              <tbody>
                {b.rows.map((r, j) => (
                  <tr key={j}>{r.map((c, k) => (k === 0 ? <th key={k}><Inline text={c} /></th> : <td key={k}><Inline text={c} /></td>))}</tr>
                ))}
              </tbody>
            </table>
          </div>,
        );
        break;
      case "chart":
        out.push(<PostChart key={i} title={b.title} series={b.series} caption={b.caption} />);
        break;
      case "point":
        out.push(
          <aside key={i} className={`post-box post-box-${b.tone ?? "info"}`}>
            <p className="post-box-title">
              <span aria-hidden="true">{b.tone === "warn" ? "⚠️" : "💡"}</span>
              {b.title}
            </p>
            <p><Inline text={b.text} /></p>
          </aside>,
        );
        break;
    }
  }
  return <>{out}</>;
}
