import { createClient } from '@supabase/supabase-js';
import { AppState } from 'react-native';
import { secureAuthStorage } from '@opurnota/native-ui/src/admin-kit';

declare const process: { env: Record<string, string | undefined> };

export const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const ANON = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';
/** Live web: only it holds the Agora key, so call tokens come from here (same route the admin website uses). */
export const TOKEN_URL = process.env.EXPO_PUBLIC_SCREEN_SHARE_URL || 'https://opurnota.app/api/screen-share-token';
export const configured = Boolean(SUPABASE_URL && ANON);

export const supabase = createClient(SUPABASE_URL || 'https://missing.invalid', ANON || 'missing', {
  auth: { storage: secureAuthStorage, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});

AppState.addEventListener('change', (state) => {
  if (state === 'active') supabase.auth.startAutoRefresh();
  else supabase.auth.stopAutoRefresh();
});
