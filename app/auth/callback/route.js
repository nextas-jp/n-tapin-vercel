import { NextResponse } from 'next/server';
import { createClient as createAdmin } from '@supabase/supabase-js';
import { createServerClient } from '@/utils/supabase/server';

function extractHubDisplayName(userInfo) {
  const candidates = [
    userInfo?.name,
    userInfo?.preferred_username,
    userInfo?.nickname,
    userInfo?.user_metadata?.display_name,
    userInfo?.user_metadata?.full_name,
    userInfo?.user_metadata?.name,
  ];
  const found = candidates.find(
    (value) => typeof value === 'string' && value.trim() !== ''
  );
  return found ? found.trim() : null;
}

export async function GET(request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get('code');
  const state = searchParams.get('state');
  const invite = searchParams.get('invite');
  const rawNext = searchParams.get('next') ?? '/';
  const next = rawNext.startsWith('/') && !rawNext.startsWith('//') ? rawNext : '/';

  const savedState = request.cookies.get('nextas_oauth_state')?.value;
  const codeVerifier = request.cookies.get('nextas_oauth_verifier')?.value;

  // =========================================================
  // 1. NEXTAS ID (SSO / OAuth 2.1) からのコールバック処理
  // =========================================================
  if (code && state && savedState) {
    if (state !== savedState || !codeVerifier) {
      return NextResponse.redirect(`${origin}/login?error=oauth_state_mismatch`);
    }

    const hubUrl = process.env.NEXTAS_ID_SUPABASE_URL;
    const clientId = process.env.NEXTAS_ID_CLIENT_ID;
    const clientSecret = process.env.NEXTAS_ID_CLIENT_SECRET;
    const redirectUri =
      process.env.NEXTAS_ID_REDIRECT_URI || `${origin}/auth/callback`;

    // 認可コードをアクセストークンに交換（HTTP Basic Auth）
    const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString(
      'base64'
    );
    const tokenRes = await fetch(`${hubUrl}/auth/v1/oauth/token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Authorization: `Basic ${basicAuth}`,
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
        code_verifier: codeVerifier,
      }),
    });

    if (!tokenRes.ok) {
      console.error('oauth token failed:', await tokenRes.text());
      return NextResponse.redirect(`${origin}/login?error=oauth_token_failed`);
    }

    const tokenData = await tokenRes.json();
    if (!tokenData.access_token) {
      return NextResponse.redirect(`${origin}/login?error=oauth_token_missing`);
    }

    // ハブからユーザー情報（email / sub / name）を取得
    const userInfoRes = await fetch(`${hubUrl}/auth/v1/oauth/userinfo`, {
      headers: {
        Authorization: `Bearer ${tokenData.access_token}`,
      },
    });

    if (!userInfoRes.ok) {
      console.error('oauth userinfo failed:', await userInfoRes.text());
      return NextResponse.redirect(`${origin}/login?error=oauth_userinfo_failed`);
    }

    const userInfo = await userInfoRes.json();
    if (!userInfo.email) {
      return NextResponse.redirect(`${origin}/login?error=oauth_email_missing`);
    }

    const hubDisplayName = extractHubDisplayName(userInfo);
    if (!hubDisplayName) {
      console.warn(
        '[auth/callback] Hub userinfo did not include display name. keys:',
        Object.keys(userInfo || {})
      );
    }

    // TapIn 側の Supabase にユーザーを用意してワンタイムトークンを発行
    const admin = createAdmin(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY,
      { auth: { autoRefreshToken: false, persistSession: false } }
    );

    const syncedMetadata = {
      nextas_id: userInfo.sub,
      ...(hubDisplayName
        ? {
          display_name: hubDisplayName,
          full_name: hubDisplayName,
          name: hubDisplayName,
        }
        : {}),
    };

    // 未登録ユーザーなら自動作成（すでに存在する場合はそのまま次へ進む）
    await admin.auth.admin.createUser({
      email: userInfo.email,
      email_confirm: true,
      user_metadata: syncedMetadata,
    });

    const { data: linkData, error: linkError } =
      await admin.auth.admin.generateLink({
        type: 'magiclink',
        email: userInfo.email,
      });

    const hashedToken = linkData?.properties?.hashed_token;
    if (linkError || !hashedToken) {
      console.error('generateLink failed:', linkError?.message);
      return NextResponse.redirect(`${origin}/login?error=session_link_failed`);
    }

    // TapIn 側の SSR クライアントでセッションを確立
    const supabase = await createServerClient();
    const { data: verifyData, error: verifyError } = await supabase.auth.verifyOtp({
      token_hash: hashedToken,
      type: 'magiclink',
    });

    if (verifyError) {
      console.error('verifyOtp failed:', verifyError.message);
      return NextResponse.redirect(`${origin}/login?error=session_verify_failed`);
    }

    // ログインのたびに Hub 側の名前・ID を TapIn 側へ最新同期
    const tapinUser = verifyData?.user || linkData?.user;
    if (tapinUser?.id) {
      const mergedMetadata = {
        ...(tapinUser.user_metadata || {}),
        ...syncedMetadata,
      };
      const { error: metaUpdateError } =
        await admin.auth.admin.updateUserById(tapinUser.id, {
          user_metadata: mergedMetadata,
        });
      if (metaUpdateError) {
        console.error(
          '[auth/callback] user_metadata sync failed:',
          metaUpdateError.message
        );
      }
      if (hubDisplayName) {
        const { data: updatedRows, error: profileUpdateError } = await admin
          .from('users')
          .update({ username: hubDisplayName })
          .eq('id', tapinUser.id)
          .select('id');
        if (profileUpdateError) {
          console.error(
            '[auth/callback] users.username update failed:',
            profileUpdateError.message
          );
        } else if (!updatedRows || updatedRows.length === 0) {
          const { error: profileInsertError } = await admin
            .from('users')
            .insert({
              id: tapinUser.id,
              username: hubDisplayName,
            });
          if (profileInsertError) {
            console.error(
              '[auth/callback] users.username insert failed:',
              profileInsertError.message
            );
          }
        }
      }
    }

    // 一時 Cookie を削除してログイン後画面へ遷移
    const response = NextResponse.redirect(`${origin}${next}`);
    response.cookies.delete('nextas_oauth_state');
    response.cookies.delete('nextas_oauth_verifier');

    return response;
  }

  // =========================================================
  // 2. 既存の TapIn 認証（メール認証・招待）のコールバック処理
  // =========================================================
  if (code) {
    const supabase = await createServerClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);

    if (error) console.error('exchange failed:', error.message);

    if (!error) {
      if (invite) {
        try {
          const {
            data: { user },
          } = await supabase.auth.getUser();

          //TODO: add in the header APP API KEY for security (once implmentation is done during MVP)
          const response = await fetch(
            `${process.env.NEXT_PUBLIC_SUPABASE_HUB_URL}/api/sales/invites/${invite}`
          );

          if (user && response.ok) {
            const inviteData = await response.json();
            if (inviteData.email.toLowerCase() === user.email.toLowerCase()) {
              const admin = createAdmin(
                process.env.NEXT_PUBLIC_SUPABASE_URL,
                process.env.SUPABASE_SERVICE_ROLE_KEY
              );

              const { error: memberError } = await admin
                .from('tenant_members')
                .upsert(
                  {
                    tenant_id: inviteData.workspace_id,
                    user_id: user.id,
                    role: 'staff',
                  },
                  { onConflict: 'tenant_id,user_id', ignoreDuplicates: true }
                );

              if (memberError) {
                console.error('membership insert failed', memberError.message);
              }
            }
          }
        } catch (e) {
          console.error('invite step failed', e);
        }
      }
      return NextResponse.redirect(`${origin}${next}`);
    }
  }

  return NextResponse.redirect(`${origin}/?error=auth`);
}