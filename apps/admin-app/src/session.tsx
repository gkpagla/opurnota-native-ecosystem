import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';

export type Status = 'loading' | 'signed_out' | 'needs_code' | 'no_access' | 'ready';

interface Value {
  status: Status;
  session: Session | null;
  name: string;
  permissions: string[];
  can: (p: string) => boolean;
  signIn: (email: string, password: string) => Promise<string | null>;
  verifyCode: (code: string) => Promise<string | null>;
  signOut: () => Promise<void>;
}

const Ctx = createContext<Value | null>(null);
export const useAdmin = () => { const v = useContext(Ctx); if (!v) throw new Error('AdminProvider missing'); return v; };

/** Same rules as the admin website: email + password, then the authenticator code (2FA, aal2). Only role "admin" gets in. */
export function AdminProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [session, setSession] = useState<Session | null>(null);
  const [name, setName] = useState('');
  const [permissions, setPermissions] = useState<string[]>([]);

  const evaluate = useCallback(async (current: Session | null) => {
    setSession(current);
    if (!current) { setStatus('signed_out'); setPermissions([]); return; }
    // Never hang or sign out because of a slow network: every step has a time limit, and a failed load is retried, not a logout.
    const limit = <T,>(p: PromiseLike<T>, ms = 12000) => Promise.race([Promise.resolve(p), new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
    try {
      const [rowRes, aal, permsRes] = await Promise.all([
        limit(supabase.from('profiles').select('nickname, role').eq('id', current.user.id).maybeSingle()),
        limit(supabase.auth.mfa.getAuthenticatorAssuranceLevel()),
        limit(supabase.rpc('admin_permissions')),
      ]);
      if (rowRes.error) throw rowRes.error;
      const profile = rowRes.data as { nickname: string; role: string } | null;
      if (profile && profile.role !== 'admin') { await supabase.auth.signOut(); setStatus('signed_out'); return; }
      if (!profile) throw new Error('no_profile');
      setName(profile.nickname);
      if (aal.error || aal.data.currentLevel !== 'aal2') { setStatus('needs_code'); return; }
      const list = Array.isArray(permsRes.data) ? (permsRes.data as string[]) : [];
      setPermissions(list);
      setStatus(list.includes('support.manage') || list.includes('payouts.read') ? 'ready' : 'no_access');
    } catch {
      setStatus((prev) => (prev === 'ready' ? prev : 'signed_out'));
    }
  }, []);

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => evaluate(data.session));
    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      if (event === 'SIGNED_OUT') void evaluate(null);
      else if (event === 'MFA_CHALLENGE_VERIFIED' || event === 'TOKEN_REFRESHED' || event === 'SIGNED_IN') void evaluate(next);
    });
    return () => data.subscription.unsubscribe();
  }, [evaluate]);

  const value = useMemo<Value>(() => ({
    status, session, name, permissions,
    can: (p) => permissions.includes(p),
    async signIn(email, password) {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      return error ? 'ইমেইল বা পাসওয়ার্ড মেলেনি।' : null;
    },
    async verifyCode(code) {
      const factors = await supabase.auth.mfa.listFactors();
      const factor = factors.data?.totp.find((f) => f.status === 'verified');
      if (!factor) return 'আগে অ্যাডমিন ওয়েবসাইটে ২-ধাপ যাচাই (2FA) চালু করুন।';
      const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: code.trim() });
      if (error) return 'কোড মেলেনি। আবার চেষ্টা করুন।';
      const { data } = await supabase.auth.getSession();
      await evaluate(data.session);
      return null;
    },
    async signOut() { await supabase.auth.signOut(); },
  }), [status, session, name, permissions]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
