"use client";

import { useState } from "react";
import { useUser } from "../user-context";
import { PageHeader } from "@/components/PageHeader";
import { createBrowserClient } from "@/utils/supabase/client";

import { deleteUserFromTapIn } from "@/actions/user";

export default function Settings() {
  const { user, setIsNotificationsEnabled, saveUserDataToDB } = useUser();
  const [isModalOpen, setModalIsOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [isWithdrawModalOpen, setWithdrawModalOpen] = useState(false);
  const [isWithdrawing, setIsWithdrawing] = useState(false);

  const handleNotificationToggle = async (e) => {
    const newValue = e.target.checked;
    setIsNotificationsEnabled(newValue);
    await saveUserDataToDB("is_notifications_enabled", newValue);
  };

  // TapIn 側のセッション・ストレージを破棄し、Hub 経由で全アプリ一括ログアウトする
  async function signOutAndRedirectToHub(supabase) {
    await supabase.auth.signOut().catch(() => { });

    try {
      Object.keys(window.localStorage).forEach((key) => {
        if (key.startsWith("sb-")) window.localStorage.removeItem(key);
      });
      window.sessionStorage.clear();
    } catch (e) {
      console.error("Storage clear error", e);
    }

    const returnUrl = encodeURIComponent(`${window.location.origin}/login`);
    const hubBaseUrl = (
      process.env.NEXT_PUBLIC_SUPABASE_HUB_URL || "http://localhost:3001"
    ).replace(/\/+$/, "");

    window.location.replace(
      `${hubBaseUrl}/logout?from=tapin&return_to=${returnUrl}`
    );
  }

  // ログアウト処理
  async function logout() {
    if (isLoggingOut) return;
    setIsLoggingOut(true);

    const supabase = createBrowserClient();
    await signOutAndRedirectToHub(supabase);
  }

  return (
    <>
      <PageHeader
        backLinkUrl="/dashboard"
        title="設定"
      />

      <section className="relative">
        <div className="card-element-slim flex flex-col gap-[32px]">
          <ul className="settings-list">
            <li className="settings-item">
              <span>通知設定</span>
              <div className="relative inline-block w-9 h-6">
                <input
                  id="switch-component-blue"
                  type="checkbox"
                  checked={user.isNotificationsEnabled}
                  onChange={handleNotificationToggle}
                  className="peer appearance-none w-9 h-6 bg-[#d9d9d9] rounded-full checked:bg-green-500 cursor-pointer transition-colors duration-300" />
                <label htmlFor="switch-component-blue" className="absolute top-0 left-0 w-6 h-6 bg-white rounded-full border border-slate-300 shadow-sm transition-transform duration-300 peer-checked:translate-x-4 peer-checked:border-green-500 cursor-pointer">
                </label>
              </div>
            </li>
            <li className="settings-item">
              <button
                className="relative w-full text-left"
                onClick={() => setModalIsOpen(true)}
              >
                <span className="relative block w-full">ログアウト<i className="chevron-icon !right-[5px]"></i></span>
              </button>
            </li>

            <li className="settings-item border-t border-gray-100 pt-4">
              <button
                className="relative w-full text-left"
                onClick={() => setWithdrawModalOpen(true)}
              >
                <span className="relative block w-full text-red-500 font-bold">退会する<i className="chevron-icon !right-[5px]"></i></span>
              </button>
            </li>
          </ul>
        </div>
      </section>

      {isModalOpen && (
        <div
          className={`
            fixed inset-0 z-50 flex items-center justify-center
            bg-black/50
            transition-opacity duration-200
            ${isModalOpen ? "opacity-100" : "pointer-events-none opacity-0"}
          `}
        >
          <div className="card-element-slim w-full max-w-[430px] mx-[20px] pt-[22px] !pb-[0] bg-white">
            <h2 className="pb-[22px] text-center font-bold text-[20px] leading-[27px]">ログアウトしますか？</h2>
            <div className="grid grid-cols-2 border-t border-[#eeeeee] divide-x">
              <div className="flex flex-col py-[16px] justify-center border-[#eeeeee]">
                <button
                  className="font-semibold text-[#a1a1a1]"
                  onClick={() => setModalIsOpen(false)}
                  disabled={isLoggingOut}
                >キャンセル</button>
              </div>
              <div className="flex flex-col py-[16px] justify-center">
                <button
                  className="font-semibold text-red-500"
                  onClick={logout}
                  disabled={isLoggingOut}
                >{isLoggingOut ? "処理中..." : "ログアウト"}</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}