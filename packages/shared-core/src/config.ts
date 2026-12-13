import type { UserRole } from './types';

export type RuntimeEnvironment = 'sandbox' | 'production';

export interface ClientRuntimeConfig {
  readonly environment: RuntimeEnvironment;
  readonly appRole: UserRole;
  readonly supabaseUrl: string;
  readonly supabaseAnonKey: string;
  readonly apiBaseUrl: string;
  readonly appVersion: string;
}

const FORBIDDEN_CLIENT_SECRET_MARKERS = [
  'service_role',
  'sb_secret_',
  'AGORA_APP_CERTIFICATE',
  'AGORA_CONFIG_KEY',
  'TURN_KEY_API_TOKEN',
  'WEB_PUSH_PRIVATE_KEY',
  'WEB_PUSH_WEBHOOK_SECRET',
] as const;

export const LIVE_PUBLIC_ENDPOINTS = {
  userApiBaseUrl: 'https://opurnota.app',
  adminBaseUrl: 'https://admin.opurnota.app',
} as const;

/**
 * Validates client-only configuration for native/web apps.
 * Enforces that NO backend/server secret ever enters client bundles.
 */
export function createClientRuntimeConfig(input: {
  environment: RuntimeEnvironment;
  appRole: UserRole;
  supabaseUrl: string;
  supabaseAnonKey: string;
  apiBaseUrl: string;
  appVersion: string;
}): ClientRuntimeConfig {
  const supabaseUrl = input.supabaseUrl.trim().replace(/\/+$/, '');
  const supabaseAnonKey = input.supabaseAnonKey.trim();
  const apiBaseUrl = input.apiBaseUrl.trim().replace(/\/+$/, '');

  if (!/^https:\/\/[a-z0-9.-]+$/i.test(supabaseUrl) && !/^http:\/\/(localhost|127\.0\.0\.1|10\.0\.2\.2)(:\d+)?$/i.test(supabaseUrl)) {
    throw new Error('Invalid Supabase URL for client runtime configuration.');
  }

  if (!/^https:\/\/[a-z0-9.-]+$/i.test(apiBaseUrl) && !/^http:\/\/(localhost|127\.0\.0\.1|10\.0\.2\.2)(:\d+)?$/i.test(apiBaseUrl)) {
    throw new Error('Invalid API base URL for client runtime configuration.');
  }

  if (!supabaseAnonKey) {
    throw new Error('Missing Supabase publishable/anon key.');
  }

  for (const marker of FORBIDDEN_CLIENT_SECRET_MARKERS) {
    if (supabaseAnonKey.includes(marker)) {
      throw new Error(`Refused to load server secret marker (${marker}) in client config.`);
    }
  }

  return Object.freeze({
    environment: input.environment,
    appRole: input.appRole,
    supabaseUrl,
    supabaseAnonKey,
    apiBaseUrl,
    appVersion: input.appVersion.trim() || '0.1.0',
  });
}
