'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { ADMIN_PERMISSIONS, isAdminPermission, type AdminPermission } from './permissions';
import { getSupabase, isMissingFunction, isSupabaseConfigured } from './supabase';

export type AdminSessionStatus =
  | 'unconfigured'
  | 'loading'
  | 'signed_out'
  | 'not_admin'
  | 'needs_mfa'
  | 'ready';

export interface AdminProfile {
  id: string;
  nickname: string;
  role: 'a' | 'b' | 'admin';
}

interface AdminSessionValue {
  status: AdminSessionStatus;
  session: Session | null;
  profile: AdminProfile | null;
  permissions: ReadonlySet<AdminPermission>;
  /** False until the sandbox admin foundation migration is applied to the connected project. */
  foundationReady: boolean;
  can: (permission: AdminPermission) => boolean;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
}

const EMPTY = new Set<AdminPermission>();

const AdminSessionContext = createContext<AdminSessionValue>({
  status: 'loading',
  session: null,
  profile: null,
  permissions: EMPTY,
  foundationReady: false,
  can: () => false,
  refresh: async () => {},
  signOut: async () => {},
});

export function AdminSessionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AdminSessionStatus>(isSupabaseConfigured ? 'loading' : 'unconfigured');
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<AdminProfile | null>(null);
  const [permissions, setPermissions] = useState<ReadonlySet<AdminPermission>>(EMPTY);
  const [foundationReady, setFoundationReady] = useState(false);

  const evaluate = useCallback(async (current: Session | null) => {
    const supabase = getSupabase();
    setSession(current);
    if (!current) {
      setProfile(null);
      setPermissions(EMPTY);
      setStatus('signed_out');
      return;
    }
    const { data: row } = await supabase
      .from('profiles')
      .select('id, nickname, role')
      .eq('id', current.user.id)
      .maybeSingle();
    const nextProfile = (row as AdminProfile | null) ?? null;
    setProfile(nextProfile);
    if (nextProfile?.role !== 'admin') {
      setPermissions(EMPTY);
      setStatus('not_admin');
      return;
    }
    const aal = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aal.error || aal.data.currentLevel !== 'aal2') {
      setPermissions(EMPTY);
      setStatus('needs_mfa');
      return;
    }
    const { data, error } = await supabase.rpc('admin_permissions');
    if (isMissingFunction(error)) {
      // Live behaviour: every MFA admin has full access. RBAC starts once the migration is applied.
      setFoundationReady(false);
      setPermissions(new Set(ADMIN_PERMISSIONS));
    } else {
      setFoundationReady(!error);
      setPermissions(new Set(Array.isArray(data) ? data.filter(isAdminPermission) : []));
    }
    setStatus('ready');
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    const supabase = getSupabase();
    let active = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (active) void evaluate(data.session);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((event, next) => {
      if (event === 'INITIAL_SESSION') return;
      // Defer Supabase calls until the auth callback releases its lock.
      setTimeout(() => {
        if (active) void evaluate(next);
      }, 0);
    });
    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [evaluate]);

  const value = useMemo<AdminSessionValue>(
    () => ({
      status,
      session,
      profile,
      permissions,
      foundationReady,
      can: (permission) => permissions.has(permission),
      refresh: async () => {
        if (!isSupabaseConfigured) return;
        const { data } = await getSupabase().auth.getSession();
        await evaluate(data.session);
      },
      signOut: async () => {
        if (isSupabaseConfigured) await getSupabase().auth.signOut({ scope: 'local' });
      },
    }),
    [status, session, profile, permissions, foundationReady, evaluate],
  );

  return <AdminSessionContext.Provider value={value}>{children}</AdminSessionContext.Provider>;
}

export function useAdminSession() {
  return useContext(AdminSessionContext);
}
