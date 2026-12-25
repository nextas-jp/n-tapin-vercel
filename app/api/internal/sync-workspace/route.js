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
    if (error) throw new Error(`listUsers failed: ${error.message}`);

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
  const workspaceId =
    typeof body?.workspaceId === "string" ? body.workspaceId.trim() : "";
  const workspaceName =
    typeof body?.workspaceName === "string" ? body.workspaceName.trim() : "";

  if ((!nextasId && !email) || !workspaceId) {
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
    if (!tapinUser) {
      return NextResponse.json({ ok: true, synced: false, reason: "not_found" });
    }

    const { data: membership } = await admin
      .from("tenant_members")
      .select("tenant_id")
      .eq("user_id", tapinUser.id)
      .eq("tenant_id", workspaceId)
      .maybeSingle();

    if (!membership) {
      return NextResponse.json({
        ok: true,
        synced: false,
        reason: "not_member",
      });
    }

    // 1. public.users.active_tenant_id を即時更新（リロード時の確実な反映用）
    const { data: updatedRows, error: usersUpdateError } = await admin
      .from("users")
      .update({ active_tenant_id: workspaceId })
      .eq("id", tapinUser.id)
      .select("id");

    if (usersUpdateError) {
      console.error(
        "[sync-workspace] users update error:",
        usersUpdateError.message
      );
      return NextResponse.json(
        { error: usersUpdateError.message },
        { status: 500 }
      );
    }

    if (!updatedRows || updatedRows.length === 0) {
      const { error: usersInsertError } = await admin.from("users").insert({
        id: tapinUser.id,
        active_tenant_id: workspaceId,
      });

      if (usersInsertError) {
        console.error(
          "[sync-workspace] users insert error:",
          usersInsertError.message
        );
        return NextResponse.json(
          { error: usersInsertError.message },
          { status: 500 }
        );
      }
    }

    // 2. user_metadata にも補助的に保存
    const { error: metaError } = await admin.auth.admin.updateUserById(
      tapinUser.id,
      {
        user_metadata: {
          ...(tapinUser.user_metadata || {}),
          ...(nextasId ? { nextas_id: nextasId } : {}),
          active_workspace_id: workspaceId,
          active_workspace_name: workspaceName,
        },
      }
    );

    if (metaError) {
      console.error("[sync-workspace] metadata error:", metaError.message);
    }

    return NextResponse.json({ ok: true, synced: true });
  } catch (error) {
    console.error("[sync-workspace] unexpected error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}