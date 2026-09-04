import Link from "next/link";
import { fetchCard, fetchPriceHistory, fetchSales } from "@/lib/api";
import {
  CARD_TYPE_LABEL,
  dateLabel,
  dayLabel,
  exclusionLabel,
  num,
  pickCondition,
  yen,
} from "@/lib/format";
import type { CardSummary, PriceHistoryResponse, SalesResponse } from "@/lib/types";
import { CardArtLarge, isLandscape } from "@/components/CardThumb";
import { ConfidenceBadge, DiffCell, MiniChange } from "@/components/Badges";
import { PriceChart } from "@/components/PriceChart";
import { ErrorBox } from "@/components/ErrorBox";

export const dynamic = "force-dynamic";

const LISTING_STATUS_LABEL: Record<string, string> = {
  open: "販売中",
  sold: "売却済み",
  withdrawn: "取消",
  unknown: "不明",
};

const RANGES: [string, string][] = [
  ["7d", "7日"],
  ["30d", "30日"],
  ["90d", "90日"],
  ["all", "全期間"],
];

// 状態が混ざると相場がぶれるので、既定は「完美品」を見せる
const CONDITIONS: [string, string][] = [
  ["mint", "完美品"],
  ["damaged", "傷あり"],
  ["all", "すべて"],
];

type SearchParams = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

export default async function CardDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const range = RANGES.some(([r]) => r === first(sp.range)) ? first(sp.range) : "30d";
  const condition = CONDITIONS.some(([c]) => c === first(sp.condition))
    ? first(sp.condition)
    : "mint";

  const cardRes = await fetchCard(id);
  if (!cardRes.ok) {
    return (
      <>
        <Link href="/cards" className="backlink">
          ← カード一覧
        </Link>
        <ErrorBox error={cardRes.error} />
      </>
    );
  }
  const card = cardRes.data;

  const [pricesRes, salesRes] = await Promise.all([
    fetchPriceHistory(id, { range, source: "yahoo_flea", condition }),
    fetchSales(id, {
      include_excluded: true,
      limit: 80,
      source: "yahoo_flea",
      condition,
    }),
  ]);

  const points = pricesRes.data?.points ?? [];
  const latest = points.at(-1) ?? null;
  const sales = salesRes.data;

  const current = pickCondition(card.conditions, condition);
  const hasSoldPrice = (current?.average_price ?? null) !== null;

  function href(next: { range?: string; condition?: string }) {
    const q = new URLSearchParams();
    q.set("range", next.range ?? range);
    q.set("condition", next.condition ?? condition);
    return `/cards/${encodeURIComponent(id)}?${q.toString()}`;
  }

  return (
    <>
      <Link href="/cards" className="backlink">
        ← カード一覧
      </Link>

      <div className={`detail-hero ${isLandscape(card) ? "landscape-hero" : ""}`}>
        <CardArtLarge card={card} />

        <div>
          <h1 className="page-title" style={{ marginTop: 0 }}>
            {card.name ?? "（名称未入力）"}
          </h1>
          <div className="chip-row" style={{ marginBottom: 14 }}>
            <span className="badge mono">{card.card_id ?? "ID未設定"}</span>
            {card.rarity ? (
              <span className={`badge ${card.rarity === "UR" ? "badge-ur" : ""}`}>
                {card.rarity}
              </span>
            ) : null}
            {card.is_parallel ? <span className="badge badge-parallel">パラレル</span> : null}
            <span className="badge">{CARD_TYPE_LABEL[card.card_type] ?? card.card_type}</span>
            {card.battle_type ? <span className="badge">{card.battle_type}</span> : null}
            {card.series ? <span className="badge">{card.series}</span> : null}
          </div>

          {/* 状態の切り替え。完美品と傷ありで相場は別に集計している */}
          <div className="segmented" style={{ marginBottom: 12 }}>
            {CONDITIONS.map(([value, label]) => (
              <Link
                key={value}
                href={href({ condition: value })}
                className={value === condition ? "active" : ""}
              >
                {label}
              </Link>
            ))}
          </div>

          <div className="panel">
            <div className="stat-label">
              {CONDITIONS.find(([c]) => c === condition)?.[1]}の
              {hasSoldPrice ? "現在相場（成約平均）" : "販売中の最安値"}
            </div>
            <div className="price-hero">
              {yen(hasSoldPrice ? current?.average_price : current?.lowest_asking_price)}
            </div>

            <div style={{ marginTop: 8 }} className="chip-row">
              {hasSoldPrice && current ? (
                <DiffCell
                  amount={current.diff_amount}
                  ratio={current.diff_ratio}
                  label={current.diff_label}
                />
              ) : null}
              <ConfidenceBadge
                confidence={current?.confidence ?? null}
                sampleCount={current?.sample_count ?? null}
              />
            </div>

            {hasSoldPrice ? (
              <div className="stat-mini-row">
                <div>
                  <div className="stat-mini-label">データ数</div>
                  <div className="stat-mini-value">{num(current?.sample_count ?? 0)}件</div>
                </div>
                <div>
                  <div className="stat-mini-label">7日間変動</div>
                  <MiniChange
                    amount={current?.change_7d_amount ?? null}
                    ratio={current?.change_7d_ratio ?? null}
                  />
                </div>
                <div>
                  <div className="stat-mini-label">30日間変動</div>
                  <MiniChange
                    amount={current?.change_30d_amount ?? null}
                    ratio={current?.change_30d_ratio ?? null}
                  />
                </div>
              </div>
            ) : null}

            {!hasSoldPrice ? (
              <div className="stat-note" style={{ marginTop: 10 }}>
                この状態の成約データはまだありません。Yahoo!フリマの出品を毎日追跡していて、
                売れた時点で成約価格として記録されます。
                {current?.asking_count
                  ? `いま ${current.asking_count} 件が出品中です。`
                  : ""}
              </div>
            ) : null}

            <dl className="kv" style={{ marginTop: 16 }}>
              {hasSoldPrice ? (
                <>
                  <dt>中央値</dt>
                  <dd>{yen(current?.median_price ?? null)}</dd>
                  <dt>最安 / 最高</dt>
                  <dd>
                    {yen(latest?.min_price ?? null)} / {yen(latest?.max_price ?? null)}
                  </dd>
                  <dt>採用 / 除外</dt>
                  <dd>
                    {num(current?.sample_count ?? 0)} / {num(latest?.excluded_count ?? null)}
                  </dd>
                </>
              ) : null}
              <dt>販売中の最安</dt>
              <dd>
                {yen(current?.lowest_asking_price ?? null)}
                {current?.asking_count ? (
                  <span className="faint" style={{ fontWeight: 500 }}>
                    {" "}
                    / {current.asking_count}件
                  </span>
                ) : null}
              </dd>
              {/* 駿河屋（Phase 3）は未実装。値が入るまで行ごと出さない */}
              {card.surugaya_buy_price !== null ? (
                <>
                  <dt>駿河屋 買取</dt>
                  <dd>{yen(card.surugaya_buy_price)}</dd>
                </>
              ) : null}
              <dt>集計日</dt>
              <dd>{dayLabel(card.price_date)}</dd>
            </dl>
          </div>

          {/* 状態ごとの比較 */}
          <div className="panel" style={{ marginTop: 12 }}>
            <div className="stat-label">状態別の比較</div>
            <dl className="kv" style={{ marginTop: 8 }}>
              {card.conditions
                .filter((c) => c.grade !== "all")
                .map((c) => (
                  <div key={c.grade} style={{ display: "contents" }}>
                    <dt>{c.label}</dt>
                    <dd>
                      {c.median_price !== null
                        ? yen(c.median_price)
                        : c.lowest_asking_price !== null
                          ? `${yen(c.lowest_asking_price)}`
                          : "—"}
                      <span className="faint" style={{ fontWeight: 500 }}>
                        {c.median_price !== null
                          ? ` / 成約${c.sample_count}件`
                          : c.asking_count
                            ? ` / 出品${c.asking_count}件`
                            : ""}
                      </span>
                    </dd>
                  </div>
                ))}
            </dl>
          </div>
        </div>
      </div>

      <h2 className="section-title">
        価格推移 <small>{CONDITIONS.find(([c]) => c === condition)?.[1]}</small>
      </h2>
      <div style={{ marginBottom: 10 }}>
        <div className="segmented">
          {RANGES.map(([value, label]) => (
            <Link
              key={value}
              href={href({ range: value })}
              className={value === range ? "active" : ""}
            >
              {label}
            </Link>
          ))}
        </div>
      </div>
      <div className="panel">
        {pricesRes.error ? <ErrorBox error={pricesRes.error} /> : <PriceChart points={points} />}
      </div>

      <h2 className="section-title">
        出品・成約の内訳 <small>相場の根拠</small>
      </h2>

      {sales && Object.keys(sales.breakdown).length > 0 ? (
        <div className="chip-row" style={{ marginBottom: 10 }}>
          {Object.entries(sales.breakdown).map(([reason, count]) => (
            <span key={reason} className={`badge ${reason === "adopted" ? "badge-high" : ""}`}>
              {exclusionLabel(reason === "adopted" ? null : reason)} {count}
            </span>
          ))}
        </div>
      ) : null}

      {salesRes.error || !sales || sales.items.length === 0 ? (
        <div className="empty">
          この状態の出品はまだ見つかっていません。
          <br />
          上の「すべて」に切り替えると、他の状態の出品が見られます。
        </div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>状態</th>
                <th>コンディション</th>
                <th className="num">価格</th>
                <th>商品タイトル</th>
                <th>判定</th>
              </tr>
            </thead>
            <tbody>
              {sales.items.map((item) => (
                <tr key={item.id} style={item.is_adopted ? undefined : { opacity: 0.55 }}>
                  <td>
                    <span
                      className={`badge ${item.listing_status === "sold" ? "badge-high" : ""}`}
                    >
                      {LISTING_STATUS_LABEL[item.listing_status] ?? item.listing_status}
                    </span>
                  </td>
                  <td>
                    <span
                      className={`badge ${item.condition_grade === "damaged" ? "badge-low" : ""}`}
                    >
                      {item.item_condition_label ?? "不明"}
                    </span>
                  </td>
                  <td className="num">
                    <strong>{yen(item.price)}</strong>
                  </td>
                  <td style={{ whiteSpace: "normal", minWidth: 220, maxWidth: 420 }}>
                    {item.url ? (
                      <a href={item.url} target="_blank" rel="noreferrer">
                        {item.title ?? item.external_id}
                      </a>
                    ) : (
                      (item.title ?? item.external_id)
                    )}
                  </td>
                  <td>
                    <span className={`badge ${item.is_adopted ? "badge-high" : "badge-low"}`}>
                      {exclusionLabel(item.exclusion_reason)}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <p className="faint" style={{ fontSize: 11.5, marginTop: 14 }}>
        「完美品」は新品・未使用に近い・目立った傷や汚れなし、「傷あり」はやや傷や汚れあり以降です。
        <br />
        初回登録 {dateLabel(card.first_seen_at)} / 最終確認 {dateLabel(card.last_seen_at)}
        {card.official_url ? (
          <>
            {" · "}
            <a href={card.official_url} target="_blank" rel="noreferrer">
              公式カードリスト
            </a>
          </>
        ) : null}
      </p>
    </>
  );
}
