import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import * as Crypto from 'expo-crypto';
import { AppState } from 'react-native';
import { phoneToEmail, pinToPassword } from '@opurnota/shared-core';
import type { ClientRuntimeConfig } from '@opurnota/shared-core';
import { secureAuthStorage } from './secureStorage';

let client: SupabaseClient | null = null;
let clientKey = '';

/** One Supabase client per app process, with the session kept in encrypted SecureStore (Android Keystore). */
export function getSupabase(config: ClientRuntimeConfig): SupabaseClient {
  const key = `${config.supabaseUrl}|${config.supabaseAnonKey}`;
  if (client && clientKey === key) return client;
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

/** Same phone + PIN identity as the live website. */
export async function credentialsFor(phone: string, pin: string) {
  return { email: phoneToEmail(phone), password: await pinToPassword(phone, pin, sha256Hex) };
}

export const randomId = () => Crypto.randomUUID();

/** Verify the current PIN with a throwaway client, then set the new PIN (live web parity). */
export async function changeAccountPin(config: ClientRuntimeConfig, email: string, current: string, next: string) {
  const phone = email.split('@')[0] ?? '';
  if (!/^01\d{9}$/.test(phone) || phoneToEmail(phone) !== email || !/^\d{6}$/.test(current) || !/^\d{6}$/.test(next) || current === next) {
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
