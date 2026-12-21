import crypto from "crypto";
import { NextResponse } from "next/server";

export async function GET(request) {
  const hubUrl = process.env.NEXTAS_ID_SUPABASE_URL;
  const clientId = process.env.NEXTAS_ID_CLIENT_ID;
  const origin = new URL(request.url).origin;
  const redirectUri =
    process.env.NEXTAS_ID_REDIRECT_URI || `${origin}/auth/callback`;

  const state = crypto.randomBytes(16).toString("hex");
  const codeVerifier = crypto.randomBytes(32).toString("base64url");
  const codeChallenge = crypto
    .createHash("sha256")
    .update(codeVerifier)
    .digest("base64url");

  const authorizeUrl = new URL(`${hubUrl}/auth/v1/oauth/authorize`);
  authorizeUrl.searchParams.set("client_id", clientId);
  authorizeUrl.searchParams.set("redirect_uri", redirectUri);
  authorizeUrl.searchParams.set("response_type", "code");
  authorizeUrl.searchParams.set("scope", "openid email profile");
  authorizeUrl.searchParams.set("state", state);
  authorizeUrl.searchParams.set("code_challenge", codeChallenge);
  authorizeUrl.searchParams.set("code_challenge_method", "S256");

  const response = NextResponse.redirect(authorizeUrl);
  const cookieOptions = {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 10,
  };

  response.cookies.set("nextas_oauth_state", state, cookieOptions);
  response.cookies.set("nextas_oauth_verifier", codeVerifier, cookieOptions);

  return response;
}