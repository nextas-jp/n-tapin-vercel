import crypto from "crypto";
import { NextResponse } from "next/server";
import { createClient as createAdmin } from "@supabase/supabase-js";

function isAuthorized(request) {
  const secret = process.env.INTERNAL_SYNC_SECRET;
  if (!secret) return false;

  const authHeader = request.headers.get("authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) return false;

  const provided = Buffer.from(authHeader.slice(7));
  const expected = Buffer.from(secret);
  if (provided.length !== expected.length) return false;

  return crypto.timingSafeEqual(provided, expected);
}

async function findTapInUser(admin, { nextasId, email }) {
  const normalizedEmail = email ? email.trim().toLowerCase() : null;
  let page = 1;
  const perPage = 200;

  while (true) {
    const { data, error } = await admin.auth.admin.listUsers({
      page,
      perPage,
    });
    if (error) {
      throw new Error(`listUsers failed: ${error.message}`);
    }

    const users = data?.users ?? [];
    const matched = users.find((u) => {
      if (nextasId && u.user_metadata?.nextas_id === nextasId) return true;
      if (normalizedEmail && u.email?.toLowerCase() === normalizedEmail) {
        return true;
      }
      return false;
    });

    if (matched) return matched;
    if (users.length < perPage) return null;
    page += 1;
  }
}

export async function POST(request) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const nextasId =
    typeof body?.nextasId === "string" ? body.nextasId.trim() : "";
  const email = typeof body?.email === "string" ? body.email.trim() : "";
  const displayName =
    typeof body?.displayName === "string" ? body.displayName.trim() : "";
  const avatarUrl =
    typeof body?.avatarUrl === "string" && body.avatarUrl.trim() !== ""
      ? body.avatarUrl.trim()
      : null;

  if ((!nextasId && !email) || !displayName) {
    return NextResponse.json(
      { error: "Missing required fields" },
      { status: 400 }
    );
  }

  const admin = createAdmin(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { autoRefreshToken: false, persistSession: false } }
  );

  try {
    const tapinUser = await findTapInUser(admin, { nextasId, email });

    // まだ一度も TapIn にログインしていないユーザーはエラーにせず正常終了（初回ログイン時に同期される）
    if (!tapinUser) {
      return NextResponse.json({ ok: true, synced: false, reason: "not_found" });
    }

    const mergedMetadata = {
      ...(tapinUser.user_metadata || {}),
      ...(nextasId ? { nextas_id: nextasId } : {}),
      display_name: displayName,
      full_name: displayName,
      name: displayName,
      ...(avatarUrl ? { avatar_url: avatarUrl, picture: avatarUrl } : {}),
    };

    const { error: metaError } = await admin.auth.admin.updateUserById(
      tapinUser.id,
      { user_metadata: mergedMetadata }
    );
    if (metaError) {
      console.error("[sync-profile] metadata update error:", metaError.message);
    }

    const profileUpdate = {
      username: displayName,
      ...(avatarUrl ? { avatar_url: avatarUrl } : {}),
    };

    const { data: updatedRows, error: updateError } = await admin
      .from("users")
      .update(profileUpdate)
      .eq("id", tapinUser.id)
      .select("id");

    if (updateError) {
      console.error("[sync-profile] users update error:", updateError.message);
      return NextResponse.json({ error: updateError.message }, { status: 500 });
    }

    if (!updatedRows || updatedRows.length === 0) {
      const { error: insertError } = await admin.from("users").insert({
        id: tapinUser.id,
        ...profileUpdate,
      });

      if (insertError) {
        console.error("[sync-profile] users insert error:", insertError.message);
        return NextResponse.json(
          { error: insertError.message },
          { status: 500 }
        );
      }
    }

    return NextResponse.json({ ok: true, synced: true });
  } catch (error) {
    console.error("[sync-profile] unexpected error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}