// リンクを知っている人だけが見られるようにするためのBasic認証。
//
// Vercel の無料プランにはパスワード保護機能が無い（Proの機能）ため、
// ここで自前でかける。URLが漏れてもパスワードが無ければ中身は見られない。
//
// 環境変数 BASIC_AUTH_USER / BASIC_AUTH_PASSWORD で設定する。
//
// 見せたい相手（お店の人など）が出たときのために、もう1組だけ「ゲスト」を持てる。
// BASIC_AUTH_GUEST_USER / BASIC_AUTH_GUEST_PASSWORD の両方を入れたときだけ有効。
// あなた自身のIDとパスワードは変えずに、ゲストの分だけ足したり消したりできる。
// ゲストは管理画面（/admin）には入れない。運営の記録が載っているため。
//
// Vercel 上では、この2つが設定されていなければ素通しではなく拒否する。
// 素通しにすると、設定を忘れた環境（Preview デプロイなど）が
// 誰でも見られる状態で公開されてしまうため。
// ローカル開発（VERCEL が付かない）では未設定なら認証をかけない。

import { NextResponse, type NextRequest } from "next/server";
import { SITE } from "@/lib/site";

/** 文字列の比較にかかる時間から答えが漏れないようにする。 */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/** 管理画面（/admin とその下）。ゲストは入れない。 */
function isAdminPath(pathname: string): boolean {
  // 大文字小文字や末尾のスラッシュ、二重スラッシュで抜けられないよう、正規化してから見る
  const p = pathname.toLowerCase().replace(/\/+/g, "/");
  return p === "/admin" || p.startsWith("/admin/");
}

function unauthorized(): NextResponse {
  return new NextResponse("認証が必要です", {
    status: 401,
    headers: {
      "WWW-Authenticate": 'Basic realm="nichirin-market", charset="UTF-8"',
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}

export function middleware(request: NextRequest) {
  const admin = isAdminPath(request.nextUrl.pathname);

  // 全体公開（2026-10-01）。/admin 以外はBasic認証を素通りにする。
  // ただし管理画面（/admin、2026-10-04に復活）は、運営の判断材料が載るため
  // 公開後も必ずBasic認証をかける。SITE.isPublic を false に戻せば、
  // サイト全体を元の限定公開（Basic認証＋noindex）にすぐ戻せる。
  if (SITE.isPublic && !admin) {
    const res = NextResponse.next();
    // 同じURLへの連打（bot・不正アクセス含む）がそのままDB(Neonのコンピュート
    // 時間)を叩かないよう、Vercelのエッジでいったん受け止める。
    // 中身は全員共通（ログイン無し・個人化無し）なので誰に対しても同じものを
    // 返してよい。5分だけ新しいリクエストをエッジのキャッシュで答え、
    // その裏で最大30分までは「ちょっと古いまま出しつつ、裏で更新」する
    // （stale-while-revalidate）。相場は日次更新なので、数分の遅れは実害が無い。
    // ※ ページ（動的に作る画面）には効いていない。Next.js が応答時に
    //   private, no-store で上書きするため（2026-11-02、応答ヘッダーで確認。
    //   効いていたのは robots.txt などだけ）。DBを起こす回数は lib/api.ts の
    //   使い回し（版を30分・結果を6時間）で抑えている。
    if (request.method === "GET") {
      res.headers.set("Cache-Control", "public, s-maxage=300, stale-while-revalidate=1800");
    }
    return res;
  }

  const user = process.env.BASIC_AUTH_USER;
  const password = process.env.BASIC_AUTH_PASSWORD;

  // 限定公開なので、検索エンジンには常に載せない
  const pass = () => {
    const res = NextResponse.next();
    res.headers.set("X-Robots-Tag", "noindex, nofollow");
    return res;
  };

  if (!user || !password) {
    // Vercel 上なら「設定漏れ = 公開」にせず、閉じておく
    return process.env.VERCEL ? unauthorized() : pass();
  }

  const header = request.headers.get("authorization");
  if (!header?.startsWith("Basic ")) return unauthorized();

  let decoded: string;
  try {
    decoded = atob(header.slice("Basic ".length));
  } catch {
    return unauthorized();
  }

  // パスワードに : が入っていても壊れないよう、最初の : だけで分ける
  const separator = decoded.indexOf(":");
  if (separator < 0) return unauthorized();

  const givenUser = decoded.slice(0, separator);
  const givenPassword = decoded.slice(separator + 1);

  if (safeEqual(givenUser, user) && safeEqual(givenPassword, password)) return pass();

  // ゲスト。管理画面以外だけ。両方の環境変数が入っているときだけ効く
  const guestUser = process.env.BASIC_AUTH_GUEST_USER;
  const guestPassword = process.env.BASIC_AUTH_GUEST_PASSWORD;
  if (
    guestUser &&
    guestPassword &&
    safeEqual(givenUser, guestUser) &&
    safeEqual(givenPassword, guestPassword) &&
    !isAdminPath(request.nextUrl.pathname)
  ) {
    return pass();
  }
  return unauthorized();
}

export const config = {
  // 画像やJSなどの静的ファイルまで認証にかけると表示が壊れるので除く
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
