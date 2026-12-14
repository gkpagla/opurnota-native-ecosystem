import { useEffect } from 'react';
import { Platform } from 'react-native';
import { callNative } from '@opurnota/call-native';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useSignedIn } from '../auth';

/**
 * Registers this phone's FCM token so the server can ring it when the app is closed.
 * Server side is additive and sandbox-only for now (supabase/sandbox/push). On a backend without
 * the RPC the call simply fails and nothing else changes.
 */
export function usePushRegistration(enabled: boolean) {
  const { supabase } = useSignedIn();
  useEffect(() => {
    if (!enabled || !callNative || Platform.OS !== 'android') return;
    const native = callNative;
    native.setSignedIn(true);
    const register = async (token: string | null) => {
      if (!token) return;
      await supabase.rpc('native_push_register', { p_token: token, p_app: 'listener', p_platform: 'android' });
    };
    void native.getPushToken().then(register);
    const sub = native.onPushToken((t) => void register(t));
    return () => sub.remove();
  }, [enabled, supabase]);
}

/** Stop ringing on this phone and forget its token (called before sign-out). */
export async function unregisterPush(supabase: SupabaseClient) {
  if (!callNative) return;
  callNative.setSignedIn(false);
  const token = await callNative.getPushToken().catch(() => null);
  if (token) await supabase.rpc('native_push_unregister', { p_token: token });
  await callNative.deletePushToken().catch(() => null);
}
