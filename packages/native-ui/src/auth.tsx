import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import type { ClientRuntimeConfig } from '@opurnota/shared-core';
import type { AppRole } from './config';
import { unregisterPush } from './call/push';
import { callNative } from '@opurnota/call-native';

export interface Profile {
  id: string;
  nickname: string;
  role: 'a' | 'b' | 'admin';
  language: string;
  avatar_url: string | null;
  is_verified: boolean;
  created_at: string;
}

interface AppContextValue {
  role: AppRole;
  config: ClientRuntimeConfig;
  supabase: SupabaseClient;
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ role, config, supabase, children }: {
  role: AppRole; config: ClientRuntimeConfig; supabase: SupabaseClient; children: ReactNode;
}) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [profileLoading, setProfileLoading] = useState(false);

  const profileIdRef = useRef<string | null>(null);
  profileIdRef.current = profile?.id ?? null;

  const loadProfile = useCallback(async (userId: string) => {
    const { data, error } = await supabase.from('profiles')
      .select('id, nickname, role, language, avatar_url, is_verified, created_at')
      .eq('id', userId).maybeSingle();
    setProfile(!error && data ? (data as Profile) : null);
  }, [supabase]);

  useEffect(() => {
    let mounted = true;
    supabase.auth.getSession()
      .then(async ({ data }) => {
        if (!mounted) return;
        setSession(data.session);
        if (data.session?.user) await loadProfile(data.session.user.id);
      })
      .catch(() => { if (mounted) setSession(null); })
      .finally(() => { if (mounted) setLoading(false); });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      if (next?.user) {
        // Show the loading screen only for a new sign-in, never for an hourly token refresh.
        if (profileIdRef.current !== next.user.id) setProfileLoading(true);
        // Defer Supabase work until the auth callback releases its lock (same as live web).
        setTimeout(() => { void loadProfile(next.user.id).finally(() => setProfileLoading(false)); }, 0);
      }
      else setProfile(null);
      if (!next) callNative?.setSignedIn(false);
    });
    return () => { mounted = false; subscription.unsubscribe(); };
  }, [supabase, loadProfile]);

  const refreshProfile = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    if (data.session?.user) await loadProfile(data.session.user.id);
  }, [supabase, loadProfile]);

  const signOut = useCallback(async () => {
    // Clear the local native gate first; a queued worker must never revive presence.
    callNative?.setSignedIn(false);
    await unregisterPush(supabase).catch(() => undefined);
    if (profile?.role === 'b') {
      // No more ringing on this phone once signed out.
      // Live parity: a listener goes offline before signing out.
      await supabase.from('presence')
        .update({ is_online: false, is_busy: false, last_seen: new Date().toISOString() })
        .eq('user_id', profile.id);
    }
    if (profile?.role === 'a') await Promise.resolve(supabase.rpc('chat_guest_offline')).catch(() => undefined);
    await supabase.auth.signOut();
    setProfile(null);
    setSession(null);
  }, [supabase, profile]);

  // Foreground + silent native FCM acks share the server's 12-minute window.
  useEffect(() => {
    if (!profile || !session) return;
    // Website visitors (throw-away Guest accounts) are not shown as online: no presence ping.
    if (session.user.user_metadata?.visitor === true) return;
    callNative?.setSignedIn(true);
    const ping = () => {
      if (AppState.currentState === 'active') void Promise.resolve(supabase.rpc('native_presence_ack')).catch(() => undefined);
    };
    ping();
    const t = setInterval(ping, 15000);
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') ping(); });
    return () => { clearInterval(t); sub.remove(); };
  }, [supabase, profile?.id, profile?.role, !!session]);

  return (
    <AppContext.Provider value={{ role, config, supabase, session, profile, loading: loading || profileLoading, refreshProfile, signOut }}>
      {children}
    </AppContext.Provider>
  );
}

export function useApp(): AppContextValue {
  const value = useContext(AppContext);
  if (!value) throw new Error('useApp must be used inside AppProvider');
  return value;
}

/** Signed-in profile helper for screens that render only after login. */
export function useSignedIn() {
  const app = useApp();
  if (!app.profile) throw new Error('Signed-in screen rendered without a profile');
  return { ...app, profile: app.profile };
}
