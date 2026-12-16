import { useEffect } from 'react';
import { PermissionsAndroid, Platform } from 'react-native';
import { callNative } from '@opurnota/call-native';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useApp, useSignedIn } from '../auth';

/**
 * Registers this phone's FCM token so the server can ring it when the app is closed.
 * Server side is additive and sandbox-only for now (supabase/sandbox/push). On a backend without
 * the RPC the call simply fails and nothing else changes.
 */
export function usePushRegistration(enabled: boolean) {
  const { supabase } = useSignedIn();
  const { role } = useApp();
  useEffect(() => {
    if (!enabled || !callNative || Platform.OS !== 'android') return;
    const native = callNative;
    native.setSignedIn(true);
    const register = async (token: string | null) => {
      if (!token) return;
      await supabase.rpc('native_push_register', { p_token: token, p_app: role === 'b' ? 'listener' : 'guest', p_platform: 'android' });
    };
    void native.getPushToken().then(register);
    const sub = native.onPushToken((t) => void register(t));
    return () => sub.remove();
  }, [enabled, supabase, role]);
}

/** Stop ringing on this phone and forget its token (called before sign-out). */
export async function unregisterPush(supabase: SupabaseClient) {
  if (!callNative) return;
  callNative.setSignedIn(false);
  const token = await callNative.getPushToken().catch(() => null);
  if (token) await supabase.rpc('native_push_unregister', { p_token: token });
  await callNative.deletePushToken().catch(() => null);
}

/**
 * Admin Broadcast: registers this phone's FCM token for the whole app (Guest or Listener), signed in or not,
 * so an admin broadcast reaches everyone who installed the app. Also asks the Android 13+ notification
 * permission once at startup (without it Android hides every notification, Broadcast included).
 * Server side: public.native_broadcast_register (sandbox/staging, switch OFF by default). Failure is silent.
 */
export function useBroadcastRegistration() {
  const { supabase, role, session } = useApp();
  const userId = session?.user.id ?? null;
  useEffect(() => {
    if (!callNative || Platform.OS !== 'android') return;
    const native = callNative;
    const app = role === 'b' ? 'listener' : 'guest';
    const register = async (token: string | null) => {
      if (!token) return;
      await supabase.rpc('native_broadcast_register', { p_token: token, p_app: app });
    };
    if (Number(Platform.Version) >= 33) {
      void PermissionsAndroid.request('android.permission.POST_NOTIFICATIONS' as never).catch(() => undefined);
    }
    void native.getPushToken().then(register).catch(() => undefined);
    const sub = native.onPushToken((t) => void register(t).catch(() => undefined));
    return () => sub.remove();
    // userId: after sign-out the token is replaced, so register the new one.
  }, [supabase, role, userId]);
}
