import { useEffect } from 'react';
import { PermissionsAndroid, Platform } from 'react-native';
import { callNative } from '@opurnota/call-native';
import { supabase } from './supabase';

/** Registers this phone for admin push (new user message, new deposit/withdraw request). Works with the app closed. */
export function useAdminPush(enabled: boolean) {
  useEffect(() => {
    if (!enabled || !callNative || Platform.OS !== 'android') return;
    const native = callNative;
    let alive = true;
    native.setSignedIn(true);
    if (Number(Platform.Version) >= 33) void PermissionsAndroid.request('android.permission.POST_NOTIFICATIONS' as never).catch(() => undefined);
    const register = async (token: string | null) => {
      if (token && alive) await supabase.rpc('admin_app_push_register', { p_token: token });
    };
    void native.getPushToken().then(register).catch(() => undefined);
    const sub = native.onPushToken((t) => void register(t).catch(() => undefined));
    return () => { alive = false; sub.remove(); };
  }, [enabled]);
}

export async function unregisterAdminPush() {
  if (!callNative) return;
  callNative.setSignedIn(false);
  const token = await callNative.getPushToken().catch(() => null);
  if (token) await supabase.rpc('admin_app_push_unregister', { p_token: token });
  await callNative.deletePushToken().catch(() => null);
}
