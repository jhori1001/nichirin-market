/**
 * AIのロボット（学習用の収集・利用者の指示で読みに来るもの・AI検索）の名前（User-Agent に含まれる文字）。
 * 2026-11-16、ユーザー指示「ほかの人がAIで読み込ませたり、悪用するときのセキュリティ」。
 * ・robots.txt で「来ないで」と伝え（robots.ts）、名乗って来たものは middleware でページを出さない（403）
 * ・Google（Googlebot・Google-Extended）は止めない（ユーザー「googleのAIはいい」。止めると検索・AdSense にも出なくなる）
 * ・リンクを貼ったときのカード表示（Twitterbot・facebookexternalhit・Discordbot など）も止めない
 * 名前を偽るロボットは止められない。完全に防ぐものではなく、大手のAIに読ませないための対策。
 */
export const AI_BOTS = [
  // OpenAI（ChatGPT）
  "GPTBot",
  "ChatGPT-User",
  "OAI-SearchBot",
  // Anthropic（Claude）
  "ClaudeBot",
  "Claude-User",
  "Claude-SearchBot",
  "Claude-Web",
  "anthropic-ai",
  // Perplexity
  "PerplexityBot",
  "Perplexity-User",
  // そのほか
  "CCBot",
  "Bytespider",
  "Applebot-Extended",
  "meta-externalagent",
  "meta-externalfetcher",
  "Amazonbot",
  "cohere-ai",
  "cohere-training-data-crawler",
  "Diffbot",
  "MistralAI-User",
  "DuckAssistBot",
  "YouBot",
  "AI2Bot",
  "Ai2Bot-Dolma",
  "Timpibot",
  "ImagesiftBot",
  "omgili",
  "Kangaroo Bot",
] as const;

const LOWER = AI_BOTS.map((b) => b.toLowerCase());

/** User-Agent がAIのロボットか */
export function isAiBot(userAgent: string | null): boolean {
  if (!userAgent) return false;
  const ua = userAgent.toLowerCase();
  return LOWER.some((b) => ua.includes(b));
}
