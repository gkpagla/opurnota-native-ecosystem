import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';
import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Fingerprint / face quick login. The user's auth email + derived password are kept in the
 * Android Keystore (expo-secure-store with requireAuthentication), so they can only be read after
 * the phone's own fingerprint/face/screen-lock check. Nothing new is stored on the server and the
 * normal phone + PIN login keeps working exactly as before.
 */
const KEY = 'opurnota.quickLogin.v1';
const INFO_KEY = 'opurnota.quickLogin.info.v1';

const secureOptions: SecureStore.SecureStoreOptions = {
  requireAuthentication: true,
  authenticationPrompt: 'অপূর্নতায় লগইন করতে যাচাই করুন',
  keychainAccessible: SecureStore.WHEN_PASSCODE_SET_THIS_DEVICE_ONLY,
};

export interface QuickLoginInfo { display: string; role: 'a' | 'b' }

export async function biometricReady(): Promise<boolean> {
  try {
    const [hardware, enrolled] = await Promise.all([LocalAuthentication.hasHardwareAsync(), LocalAuthentication.isEnrolledAsync()]);
    return hardware && enrolled && SecureStore.canUseBiometricAuthentication();
  } catch {
    return false;
  }
}

/** Non-secret label for the login button (which number is saved). Readable without biometrics. */
export async function quickLoginInfo(): Promise<QuickLoginInfo | null> {
  try {
    const raw = await SecureStore.getItemAsync(INFO_KEY);
    return raw ? (JSON.parse(raw) as QuickLoginInfo) : null;
  } catch {
    return null;
  }
}

export async function enableQuickLogin(credentials: { email: string; password: string }, info: QuickLoginInfo): Promise<void> {
  await SecureStore.setItemAsync(KEY, JSON.stringify(credentials), secureOptions);
  await SecureStore.setItemAsync(INFO_KEY, JSON.stringify(info));
}

export async function disableQuickLogin(): Promise<void> {
  await SecureStore.deleteItemAsync(KEY, secureOptions).catch(() => undefined);
  await SecureStore.deleteItemAsync(INFO_KEY).catch(() => undefined);
}

export type QuickLoginResult = { ok: true } | { ok: false; reason: 'cancelled' | 'stale' | 'failed'; message?: string };

/** Reads the saved credential (OS shows the biometric prompt) and signs in. */
export async function signInWithQuickLogin(supabase: SupabaseClient): Promise<QuickLoginResult> {
  let raw: string | null;
  try {
    raw = await SecureStore.getItemAsync(KEY, secureOptions);
  } catch {
    return { ok: false, reason: 'cancelled' };
  }
  if (!raw) {
    // Keystore key was invalidated (new fingerprint added) or nothing saved.
    await disableQuickLogin();
    return { ok: false, reason: 'stale' };
  }
  const credentials = JSON.parse(raw) as { email: string; password: string };
  const { error } = await supabase.auth.signInWithPassword(credentials);
  if (!error) return { ok: true };
  if (/invalid login credentials/i.test(error.message)) {
    // PIN was changed (here or on the website): the saved copy is useless now.
    await disableQuickLogin();
    return { ok: false, reason: 'stale' };
  }
  return { ok: false, reason: 'failed', message: error.message };
}
