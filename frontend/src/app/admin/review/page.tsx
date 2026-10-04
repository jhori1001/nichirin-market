import type { Metadata } from "next";
import { query } from "@/lib/db";
import { dateLabel, yen } from "@/lib/format";
import { confirmListing, excludeListing } from "./actions";

export const metadata: Metadata = {
  title: "レビュー待ち | 管理画面",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

interface ReviewCandidate {
  id: number;
  external_id: string;
  url: string | null;
  title: string | null;
  description_excerpt: string | null;
  price: number;
  listing_status: string;
  condition_grade: string;
  first_seen_at: string | null;
  card_id: string | null;
  card_name: string | null;
  series: string | null;
  rarity: string | null;
}

/**
 * タイトルに手がかりが無く、SILENT_DEFAULT（1弾として無条件採用）で
 * 決めてしまった出品のうち、まだこの画面で確認していないもの。
 *
 * raw の形は listing_tracker.py / sales_ingest.py が書く
 * {"match": {"silent_default": true, ...}} に合わせてある。
 * 確認済みかどうかは raw.admin_review の有無で見分ける（excludeListing は
 * is_adopted を false にするので、そちらは自然にこの一覧から消える）。
 */
async function fetchCandidates(): Promise<ReviewCandidate[]> {
  return query<ReviewCandidate>(
    `select l.id,
            l.external_id,
            l.url,
            l.title,
            l.description_excerpt,
            l.price,
            l.listing_status,
            l.condition_grade,
            l.first_seen_at::text as first_seen_at,
            c.card_id,
            c.name as card_name,
            c.series,
            c.rarity
       from sale_listings l
       join cards c on c.id = l.card_pk
      where l.is_adopted = true
        and (l.raw -> 'match' ->> 'silent_default') = 'true'
        and (l.raw -> 'admin_review') is null
      order by l.first_seen_at desc nulls last
      limit 50`,
  );
}

export default async function AdminReviewPage() {
  const candidates = await fetchCandidates();

  return (
    <article className="admin-review">
      <h1 className="page-title">レビュー待ち</h1>
      <p className="page-sub">
        タイトルに手がかりが無く、1弾として無条件で採用した出品（SILENT_DEFAULT）。
        説明文を見て、合っていれば「これで合ってる」、違っていれば除外する。
      </p>

      {candidates.length === 0 ? (
        <p className="admin-review-empty">レビュー待ちはありません。</p>
      ) : (
        <ul className="admin-review-list">
          {candidates.map((c) => (
            <li key={c.id} className="admin-review-item">
              <div className="admin-review-head">
                <span className="admin-review-card">
                  {c.card_name ?? "（名称未設定）"}
                  {c.card_id ? ` (${c.card_id})` : ""}
                  {c.series ? ` ・ ${c.series}` : ""}
                  {c.rarity ? ` ・ ${c.rarity}` : ""}
                </span>
                <span className="admin-review-price">{yen(c.price)}</span>
              </div>

              <p className="admin-review-title">{c.title ?? "（タイトル無し）"}</p>

              {c.description_excerpt ? (
                <p className="admin-review-desc">{c.description_excerpt}</p>
              ) : (
                <p className="admin-review-desc admin-review-desc-empty">
                  （説明文を取得できていません）
                </p>
              )}

              <div className="admin-review-meta">
                <span>{c.listing_status}</span>
                <span>{c.condition_grade}</span>
                <span>{dateLabel(c.first_seen_at)}</span>
                {c.url ? (
                  <a href={c.url} target="_blank" rel="noreferrer">
                    出品を見る
                  </a>
                ) : null}
              </div>

              <div className="admin-review-actions">
                <form action={confirmListing}>
                  <input type="hidden" name="id" value={c.id} />
                  <button type="submit" className="admin-review-btn admin-review-btn-ok">
                    これで合ってる
                  </button>
                </form>

                <form action={excludeListing} className="admin-review-exclude-form">
                  <input type="hidden" name="id" value={c.id} />
                  <input
                    type="text"
                    name="note"
                    placeholder="除外する理由（省略可）"
                    className="admin-review-note"
                  />
                  <button type="submit" className="admin-review-btn admin-review-btn-ng">
                    取り違えなので除外
                  </button>
                </form>
              </div>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}
