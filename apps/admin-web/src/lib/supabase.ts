'use client';

import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export type AdminEnvironment = 'sandbox' | 'production';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim().replace(/\/+$/, '') ?? '';
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ?? '';

/** Shown in the top bar. Anything other than "production" is treated as sandbox. */
export const adminEnvironment: AdminEnvironment =
  process.env.NEXT_PUBLIC_OPURNOTA_ENV === 'production' ? 'production' : 'sandbox';

const SECRET_MARKERS = ['service_role', 'sb_secret_'];

/**
 * No built-in default project: the admin panel only connects to the Supabase project named in env,
 * so a developer cannot reach production by accident.
 */
export const isSupabaseConfigured =
  /^https:\/\/[a-z0-9.-]+$/i.test(url) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(url)
    ? anonKey.length > 0 && !SECRET_MARKERS.some((marker) => anonKey.includes(marker))
    : false;

let client: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase is not configured for the admin panel.');
  }
  client ??= createClient(url, anonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });
  return client;
}

/** PostgREST/Postgres codes meaning "this RPC does not exist yet" (sandbox migration not applied). */
export function isMissingFunction(error: { code?: string } | null | undefined): boolean {
  return error?.code === 'PGRST202' || error?.code === '42883';
}
