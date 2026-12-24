import { createServerClient as createSupabaseServerClient } from '@supabase/ssr';
import { NextResponse } from 'next/server';

const ALLOWED_ORIGINS = [
  process.env.NEXT_PUBLIC_SUPABASE_HUB_URL || 'https://mvp-hub-jet.vercel.app',
  'http://localhost:3000',
  'http://localhost:3001',
]
  .filter(Boolean)
  .map((url) => {
    try {
      return new URL(url.trim()).origin;
    } catch {
      return url.trim();
    }
  });

function getSafeReturnTo(request, returnTo) {
  const selfOrigin = request.nextUrl.origin;
  const fallback = `${selfOrigin}/login`;
  if (!returnTo) return fallback;

  try {
    const parsed = new URL(returnTo);
    if (
      parsed.origin === selfOrigin ||
      ALLOWED_ORIGINS.includes(parsed.origin)
    ) {
      return parsed.toString();
    }
  } catch {
    if (returnTo.startsWith('/') && !returnTo.startsWith('//')) {
      return new URL(returnTo, selfOrigin).toString();
    }
  }

  return fallback;
}

export async function GET(request) {
  const returnTo = request.nextUrl.searchParams.get('return_to');
  const redirectUrl = getSafeReturnTo(request, returnTo);
  const redirectResponse = NextResponse.redirect(redirectUrl);
  redirectResponse.headers.set('Cache-Control', 'no-store');

  const clearedNames = new Set();

  const supabase = createSupabaseServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) => {
            clearedNames.add(name);
            redirectResponse.cookies.set(name, value, options);
          });
        },
      },
    }
  );

  await supabase.auth.signOut().catch(() => {});

  request.cookies.getAll().forEach((cookie) => {
    if (
      !clearedNames.has(cookie.name) &&
      (cookie.name.startsWith('sb-') || cookie.name.includes('auth-token'))
    ) {
      redirectResponse.cookies.set(cookie.name, '', {
        path: '/',
        maxAge: 0,
      });
    }
  });

  return redirectResponse;
}