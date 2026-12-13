'use client';

import type { FlagOverrideMap } from '@opurnota/feature-flags';
import { getSupabase, isMissingFunction } from './supabase';

export interface MaintenanceSetting {
  enabled: boolean;
  roles: Array<'a' | 'b'>;
  message: string;
}

export interface TermsVersionSetting {
  version: string;
  effective_at: string | null;
}

export interface RuntimeConfig {
  flags: FlagOverrideMap;
  maintenance: MaintenanceSetting;
  termsVersion: TermsVersionSetting;
}

export type RuntimeConfigResult =
  | { state: 'ok'; config: RuntimeConfig }
  | { state: 'missing' }
  | { state: 'error' };

/** Reads public.app_runtime_config(), the same read model the Guest and Listener apps use. */
export async function loadRuntimeConfig(): Promise<RuntimeConfigResult> {
  const { data, error } = await getSupabase().rpc('app_runtime_config');
  if (isMissingFunction(error)) return { state: 'missing' };
  if (error || !data || typeof data !== 'object') return { state: 'error' };
  return { state: 'ok', config: data as RuntimeConfig };
}
