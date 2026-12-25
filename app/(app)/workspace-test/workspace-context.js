'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { createBrowserClient } from "@/utils/supabase/client";

const WorkspaceCtx = createContext(null);
const supabase = createBrowserClient();

export function WorkspaceProvider({ children }) {
  const [list, setList] = useState([]);
  const [currentId, setCurrentId] = useState(null);
  const userIdRef = useRef(null);

  const loadWorkspaces = useCallback(async (userId) => {
    if (!userId) {
      setList([]);
      setCurrentId(null);
      return;
    }

    const [{ data: memberRows, error: memberError }, { data: userRow }] =
      await Promise.all([
        supabase
          .from('tenant_members')
          .select('tenant_id, role, tenants(name)')
          .eq('user_id', userId),
        supabase
          .from('users')
          .select('active_tenant_id')
          .eq('id', userId)
          .maybeSingle(),
      ]);

    if (memberError) {
      console.error('[WorkspaceProvider] tenant_members fetch failed:', memberError.message);
      return;
    }

    const rows = memberRows ?? [];
    setList(rows);

    const dbActiveId = userRow?.active_tenant_id ?? null;
    const savedLocalId =
      typeof window !== 'undefined' ? localStorage.getItem('currentTenantId') : null;

    // 優先順位: 1. DB の active_tenant_id（Hub 同期値） -> 2. localStorage -> 3. 先頭の所属店舗
    const resolvedId =
      rows.find((r) => r.tenant_id === dbActiveId)?.tenant_id ??
      rows.find((r) => r.tenant_id === savedLocalId)?.tenant_id ??
      rows[0]?.tenant_id ??
      null;

    if (resolvedId && typeof window !== 'undefined') {
      localStorage.setItem('currentTenantId', resolvedId);
    }

    setCurrentId(resolvedId);
  }, []);

  useEffect(() => {
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      const nextUserId = session?.user?.id ?? null;
      userIdRef.current = nextUserId;
      void loadWorkspaces(nextUserId);
    });

    // 別タブの Hub で店舗を切り替えて TapIn に戻った際も自動追従する
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && userIdRef.current) {
        void loadWorkspaces(userIdRef.current);
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      subscription.unsubscribe();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [loadWorkspaces]);

  const switchTo = useCallback(async (id) => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('currentTenantId', id);
    }
    setCurrentId(id);

    // TapIn 側で手動切替した際も DB の active_tenant_id を合わせておく
    if (userIdRef.current) {
      const { error } = await supabase
        .from('users')
        .update({ active_tenant_id: id })
        .eq('id', userIdRef.current);

      if (error) {
        console.error('[WorkspaceProvider] active_tenant_id update failed:', error.message);
      }
    }
  }, []);

  const current = list.find((r) => r.tenant_id === currentId) ?? null;

  return (
    <WorkspaceCtx.Provider value={{ list, current, role: current?.role, switchTo }}>
      {children}
    </WorkspaceCtx.Provider>
  );
}

export function useWorkspace() {
  const context = useContext(WorkspaceCtx);

  if (!context) {
    throw new Error("useWorkspace must be used within a WorkspaceProvider");
  }

  return context;
}