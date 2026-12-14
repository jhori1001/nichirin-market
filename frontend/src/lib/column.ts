import { GUIDES } from "@/lib/guides";

/**
 * コラム（読み物のメディア。2026-12-14〜、ユーザー指示「カドソバも同じようにコラム作って」。
 * アイカツ（aikatsu-market）のコラムと同じ作り）。
 *
 * 日付つきの記事は frontend/content/column/<slug>.json に1本1ファイル（毎日の予約実行で書く。手順は docs/07_column.md）。
 * 以前の「ガイド」（/guide/…）は「はじめての人向け」としてコラムにまとめた。アドレスはそのまま（検索に登録済みのため）。
 * Actions も Neon も増やさない（記事の数字は書いた日に公開サイトから読み、ファイルに固める）。
 */
export type ColumnCategory = "ranking" | "news" | "character" | "beginner";

export const CATEGORIES: { key: ColumnCategory; label: string; lead: string }[] = [
  { key: "ranking", label: "相場まとめ", lead: "値段のランキング・値上がり値下がり・弾ごとのまとめ" },
  { key: "news", label: "新弾・新カード", lead: "新しい弾やカードと、その相場" },
  { key: "character", label: "キャラクター別", lead: "キャラクターごとのカードと値段" },
  { key: "beginner", label: "はじめての人向け", lead: "相場の見方・レアリティ・フリマで買うときの注意・保管" },
];

export type ColumnArticle = {
  href: string;
  title: string;
  description: string;
  icon: string;
  updated: string;
  category: ColumnCategory;
  /** 毎晩の数字で中身が変わるページ（一覧に「毎日更新」と出す） */
  daily?: boolean;
  /** 一覧のサムネに出すカードの絵（画像のキー。無ければアイコン） */
  thumb?: string[];
};

/** 日付の無い記事（毎日変わるページ） */
export const COLUMN_ARTICLES: ColumnArticle[] = [
  {
    href: "/ranking",
    title: "鬼滅の刃 日輪バトルスラッシュ 相場ランキング【毎日更新】",
    description: "フリマで販売中の平均の高い順に、全カードを並べたランキングです。前日比・弾・レアリティでも並べ替えられます。",
    icon: "👑",
    updated: "2026-12-14",
    category: "ranking",
    daily: true,
  },
];

/** コラムの全記事（ガイドも「はじめての人向け」として含める） */
export const ALL_ARTICLES: ColumnArticle[] = [
  ...COLUMN_ARTICLES,
  ...GUIDES.map((g) => ({
    href: `/guide/${g.slug}`,
    title: g.title,
    description: g.description,
    icon: g.icon,
    updated: g.updated,
    category: "beginner" as const,
  })),
];
