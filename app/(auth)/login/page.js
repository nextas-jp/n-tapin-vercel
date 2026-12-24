"use client";

import { PrimaryButton } from "@/components/Buttons";
import { PageHeader } from "@/components/PageHeader";

import { createBrowserClient } from "@/utils/supabase/client";

export default function Login() {
  const hubBaseUrl = (
    process.env.NEXT_PUBLIC_SUPABASE_HUB_URL || "http://localhost:3001"
  ).replace(/\/+$/, "");
  const signupUrl = `${hubBaseUrl}/signup?from=tapin`;

  function handleSSOLogin() {
    window.location.href = "/auth/nextas";
  }

  return (
    <>
      <PageHeader
        title="ログイン"
        description="統合アカウント（NEXTAS ID）を使用してログインしてください。"
      />

      <section className="relative">
        <div className="flex flex-col gap-[24px]">
          <div className="card-element flex flex-col gap-[16px]">
            <div onClick={handleSSOLogin}>
              <PrimaryButton>NEXTAS IDでログイン</PrimaryButton>
            </div>
            <p className="text-center text-[16px] leading-[22px]">
              <a href={signupUrl}>
                アカウントをお持ちでない方は
                <span className="underline">こちら</span>
              </a>
            </p>
          </div>
        </div>
      </section>
    </>
  );
}