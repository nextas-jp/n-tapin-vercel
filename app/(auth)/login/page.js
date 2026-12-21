"use client";

import { PrimaryButton } from "@/components/Buttons";
import { PageHeader } from "@/components/PageHeader";

import { createBrowserClient } from "@/utils/supabase/client";

export default function Login() {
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
          <div className="card-element flex flex-col gap-[8px]">
            <div onClick={handleSSOLogin}>
              <PrimaryButton>NEXTAS IDでログイン</PrimaryButton>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}