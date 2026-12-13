import { createClientRuntimeConfig, LIVE_PUBLIC_ENDPOINTS, type ClientRuntimeConfig, type RuntimeEnvironment } from '@opurnota/shared-core';

export type AppRole = 'a' | 'b';

declare const process: { env: Record<string, string | undefined> };

/**
 * Build-time client configuration. Expo inlines EXPO_PUBLIC_* values when the APK is built.
 * Only public values belong here: Supabase URL and publishable key, API base URL.
 * Native development must point at a disposable sandbox project, never production,
 * unless the owner approves a production build.
 */
export function readNativeConfig(role: AppRole, appVersion: string):
  | { ok: true; config: ClientRuntimeConfig }
  | { ok: false; reason: string } {
  // Each variable is read statically so Metro can inline it.
  const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
  const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';
  const apiBaseUrl = process.env.EXPO_PUBLIC_API_BASE_URL || LIVE_PUBLIC_ENDPOINTS.userApiBaseUrl;
  const environment: RuntimeEnvironment = process.env.EXPO_PUBLIC_APP_ENV === 'production' ? 'production' : 'sandbox';

  if (!supabaseUrl || !supabaseAnonKey) {
    return {
      ok: false,
      reason: 'অ্যাপের সার্ভার সংযোগ সেট করা হয়নি। বিল্ডের সময় EXPO_PUBLIC_SUPABASE_URL এবং EXPO_PUBLIC_SUPABASE_ANON_KEY দিন।',
    };
  }
  try {
    return {
      ok: true,
      config: createClientRuntimeConfig({ environment, appRole: role, supabaseUrl, supabaseAnonKey, apiBaseUrl, appVersion }),
    };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : 'অ্যাপের কনফিগারেশন সঠিক নয়।' };
  }
}
