import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import * as Crypto from 'expo-crypto';
import { AppState } from 'react-native';
import { identityFromEmail, identityPinToPassword, identityToEmail } from '@opurnota/shared-core';
import type { ClientRuntimeConfig } from '@opurnota/shared-core';
import { secureAuthStorage } from './secureStorage';
import { callNative } from '@opurnota/call-native';

let client: SupabaseClient | null = null;
let clientKey = '';

/** One Supabase client per app process, with the session kept in encrypted SecureStore (Android Keystore). */
export function getSupabase(config: ClientRuntimeConfig): SupabaseClient {
  const key = `${config.supabaseUrl}|${config.supabaseAnonKey}`;
  if (client && clientKey === key) return client;
  void callNative?.configurePresence(config.supabaseUrl, config.supabaseAnonKey)?.catch(() => undefined);
  client = createClient(config.supabaseUrl, config.supabaseAnonKey, {
    auth: {
      storage: secureAuthStorage,
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
  });
  clientKey = key;
  const current = client;
  // Refresh tokens only while the app is in the foreground (Supabase guidance for React Native).
  AppState.addEventListener('change', (state) => {
    if (state === 'active') current.auth.startAutoRefresh();
    else current.auth.stopAutoRefresh();
  });
  return client;
}

export const sha256Hex = (input: string) =>
  Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, input, { encoding: Crypto.CryptoEncoding.HEX });

/**
 * Phone identity + PIN -> Supabase credentials. For a Bangladesh `01…` identity this is exactly the
 * live website mapping; an international identity (`00…`) uses the same scheme (shared-core phone.ts).
 */
export async function credentialsFor(identity: string, pin: string) {
  return { email: identityToEmail(identity), password: await identityPinToPassword(identity, pin, sha256Hex) };
}

export const randomId = () => Crypto.randomUUID();

/** Verify the current PIN with a throwaway client, then set the new PIN (live web parity). */
export async function changeAccountPin(config: ClientRuntimeConfig, email: string, current: string, next: string) {
  const phone = identityFromEmail(email) ?? '';
  if (!phone || identityToEmail(phone) !== email || !/^\d{6}$/.test(current) || !/^\d{6}$/.test(next) || current === next) {
    return 'বর্তমান ও নতুন পিন আলাদা হতে হবে এবং দুটিই ৬ ডিজিটের হতে হবে।';
  }
  const verifier = createClient(config.supabaseUrl, config.supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { error } = await verifier.auth.signInWithPassword(await credentialsFor(phone, current));
  if (error) return 'বর্তমান পিন যাচাই করা যায়নি। পিন দেখে আবার চেষ্টা করুন।';
  try {
    const { error: updateError } = await verifier.auth.updateUser({ password: (await credentialsFor(phone, next)).password });
    return updateError ? 'পিন পরিবর্তন করা যায়নি। আবার চেষ্টা করুন।' : null;
  } finally {
    await verifier.auth.signOut({ scope: 'local' });
  }
}

/** Checks the PIN with a throwaway client (the signed-in session is untouched); returns the credentials if right. */
export async function verifyPin(config: ClientRuntimeConfig, email: string, pin: string) {
  const identity = identityFromEmail(email);
  if (!identity || !/^\d{6}$/.test(pin)) return null;
  const credentials = await credentialsFor(identity, pin);
  const verifier = createClient(config.supabaseUrl, config.supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { error } = await verifier.auth.signInWithPassword(credentials);
  await verifier.auth.signOut({ scope: 'local' }).catch(() => undefined);
  return error ? null : credentials;
}
