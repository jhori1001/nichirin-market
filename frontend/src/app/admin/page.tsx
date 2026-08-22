import Link from "next/link";
import { apiGet } from "@/lib/api";
import { dateLabel, num } from "@/lib/format";
import type { BatchOut, CrawlLogOut, MasterStatus } from "@/lib/types";
import { CardArtMini } from "@/components/CardThumb";
import { ErrorBox } from "@/components/ErrorBox";

export const dynamic = "force-dynamic";

const STATUS_LABEL: Record<string, string> = {
  success: "成功",
  partial: "一部失敗",
  failed: "失敗",
  running: "実行中",
  skipped: "スキップ",
};

function statusBadge(status: string) {
  const cls =
    status === "success"
      ? "badge-high"
      : status === "partial" || status === "running"
        ? "badge-mid"
        : status === "failed"
          ? "badge-low"
          : "";
  return <span className={`badge ${cls}`}>{STATUS_LABEL[status] ?? status}</span>;
}

export default async function AdminPage() {
  const [batchesRes, logsRes, masterRes] = await Promise.all([
    apiGet<BatchOut[]>("/api/admin/batches?limit=20"),
    apiGet<CrawlLogOut[]>("/api/admin/logs?status=failed&limit=50"),
    apiGet<MasterStatus>("/api/admin/master/status?limit=200"),
  ]);

  if (!batchesRes.ok) {
    return (
      <>
        <h1 className="page-title">管理</h1>
        <ErrorBox error={batchesRes.error} />
      </>
    );
  }

  const batches = batchesRes.data;
  const failedLogs = logsRes.data ?? [];
  const master = masterRes.data;

  return (
    <>
      <h1 className="page-title">管理</h1>
      <p className="page-sub">バッチの実行状況とマスタ整備状況</p>

      <section>
        <h2 className="section-title">
          バッチ実行履歴 <small>直近20件</small>
        </h2>
        <div className="table-wrap">
          {batches.length === 0 ? (
            <div className="empty">
              まだバッチを実行していません。
              <br />
              <code className="mono">
                docker compose exec api python -m app.jobs.crawl_konami
              </code>
            </div>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>ジョブ</th>
                  <th>状態</th>
                  <th>開始</th>
                  <th>終了</th>
                  <th>結果</th>
                </tr>
              </thead>
              <tbody>
                {batches.map((batch) => (
                  <tr key={batch.id}>
                    <td className="mono">{batch.name}</td>
                    <td>{statusBadge(batch.status)}</td>
                    <td>{dateLabel(batch.started_at)}</td>
                    <td>{batch.finished_at ? dateLabel(batch.finished_at) : "—"}</td>
                    <td style={{ whiteSpace: "normal", maxWidth: 520 }}>
                      {batch.error ? (
                        <span className="diff-up">{batch.error.split("\n").at(-2) ?? "エラー"}</span>
                      ) : batch.stats ? (
                        <span className="mono" style={{ fontSize: 11 }}>
                          {Object.entries(batch.stats)
                            .map(([k, v]) => `${k}=${String(v)}`)
                            .join("  ")}
                        </span>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      <section>
        <h2 className="section-title">
          失敗ログ <small>status=failed のみ</small>
        </h2>
        <div className="table-wrap">
          {failedLogs.length === 0 ? (
            <div className="empty">失敗した処理はありません。</div>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>日時</th>
                  <th>ジョブ</th>
                  <th className="num">HTTP</th>
                  <th>内容</th>
                  <th>対象URL</th>
                </tr>
              </thead>
              <tbody>
                {failedLogs.map((log) => (
                  <tr key={log.id}>
                    <td>{dateLabel(log.started_at)}</td>
                    <td className="mono">{log.job_name}</td>
                    <td className="num">{log.http_status ?? "—"}</td>
                    <td style={{ whiteSpace: "normal", maxWidth: 460 }}>{log.message ?? "—"}</td>
                    <td className="mono" style={{ fontSize: 11, maxWidth: 260, overflow: "hidden" }}>
                      {log.target_url ?? "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      <section>
        <h2 className="section-title">
          マスタ整備状況{" "}
          <small>
            {master ? `${master.complete} / ${master.total} 枚が入力済み` : "取得できませんでした"}
          </small>
        </h2>

        {master && master.incomplete_cards.length > 0 ? (
          <>
            <div className="notice" style={{ marginBottom: 12 }}>
              <h3>カードID・カード名が未入力のカードがあります</h3>
              <p style={{ margin: 0 }}>
                公式サイトのHTMLにはカードIDとカード名が含まれていないため、画像を見ながら一度だけ手入力します。
              </p>
              <pre>
                {"docker compose exec api python -m app.jobs.master_csv export\n"}
                {"# backend/data/card_master_seed.csv を編集\n"}
                {"docker compose exec api python -m app.jobs.master_csv import"}
              </pre>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th style={{ width: 56 }}>画像</th>
                    <th>公式キー</th>
                    <th>カードタイプ</th>
                    <th>レアリティ</th>
                    <th>バトルタイプ</th>
                    <th>収録弾</th>
                  </tr>
                </thead>
                <tbody>
                  {master.incomplete_cards.map((card) => (
                    <tr key={card.id}>
                      <td>
                        <Link href={`/cards/${card.konami_image_key}`}>
                          <CardArtMini card={card} />
                        </Link>
                      </td>
                      <td className="mono" style={{ fontSize: 11 }}>
                        {card.konami_image_key}
                      </td>
                      <td>{card.card_type}</td>
                      <td>{card.rarity ?? "—"}</td>
                      <td>{card.battle_type ?? "—"}</td>
                      <td>{card.series ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <div>
            <div className="empty">
              {master && master.total > 0
                ? `全 ${num(master.total)} 枚のマスタが整備済みです。`
                : "カードがまだ登録されていません。"}
            </div>
          </div>
        )}
      </section>
    </>
  );
}
