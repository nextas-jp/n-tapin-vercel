import { createServerClient as createSupabaseServerClient } from "@supabase/ssr";
import { NextResponse } from "next/server";
import { REMEMBER_COOKIE, REMEMBER_MAX_AGE } from "@/constants";

// app/(app) 配下の実パスに合わせる（/posts → /post、不足していたパスを追加）
const PROTECTED_PATHS = [
  "/dashboard",
  "/attendance",
  "/notifications",
  "/post",
  "/profile",
  "/settings",
  "/queue-test",
  "/workspace-test",
];

export async function middleware(request) {
  const pathname = request.nextUrl.pathname;

  // OAuth開始(/auth/nextas)やコールバック(/auth/callback)では
  // 余計な getUser() 通信や Cookie 操作をせずそのまま通す
  if (pathname.startsWith("/auth/")) {
    return NextResponse.next({ request });
  }

  let response = NextResponse.next({ request });

  const isRemembered = request.cookies.get(REMEMBER_COOKIE)?.value !== "false";

  const supabase = createSupabaseServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      cookieOptions: isRemembered ? { maxAge: REMEMBER_MAX_AGE } : {},
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  // userだけでなく、無効化された際のエラー(error)も取得する
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  const isProtected = PROTECTED_PATHS.some((path) => pathname.startsWith(path));

  if (error) console.log("🚨 セッションエラー検知:", error.message);

  // ユーザーが存在しない、またはBan等でエラーになった場合は TapIn の /login へ戻す
  if (isProtected && (!user || error)) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    loginUrl.search = "";

    const redirectResponse = NextResponse.redirect(loginUrl);

    // ブラウザに残っている Supabase の認証クッキーを確実に削除
    request.cookies.getAll().forEach((cookie) => {
      if (cookie.name.startsWith("sb-") || cookie.name.includes("auth-token")) {
        redirectResponse.cookies.set(cookie.name, "", {
          path: "/",
          maxAge: 0,
        });
      }
    });

    return redirectResponse;
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};