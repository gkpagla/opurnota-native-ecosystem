import * as Application from 'expo-application';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Platform } from 'react-native';
import { useEffect, useState } from 'react';
import { sha256Hex } from './supabase';

/** Switches the login/registration screens need. Admin controls them (growth.feature_flags). */
export interface AuthConfig {
  international_enabled: boolean;
  otp_required: boolean;
  passkey_enabled: boolean;
  biometric_enabled: boolean;
  otp_expiry_seconds: number;
  otp_cooldown_seconds: number;
  /** true when the server has the account guard migration; false = live behaviour, send live metadata only. */
  server: boolean;
}

/**
 * Used when the server does not have the account guard migration (e.g. live today):
 * Bangladesh numbers only and no OTP, exactly the live behaviour.
 */
export const LIVE_AUTH_CONFIG: AuthConfig = {
  international_enabled: false,
  otp_required: false,
  passkey_enabled: false,
  biometric_enabled: true,
  otp_expiry_seconds: 180,
  otp_cooldown_seconds: 60,
  server: false,
};

export async function loadAuthConfig(supabase: SupabaseClient, role: 'a' | 'b'): Promise<AuthConfig> {
  try {
    const { data, error } = await supabase.rpc('account_guard_public_config', { p_role: role });
    if (error || !data || typeof data !== 'object') return LIVE_AUTH_CONFIG;
    return { ...LIVE_AUTH_CONFIG, ...(data as Partial<AuthConfig>), server: true };
  } catch {
    return LIVE_AUTH_CONFIG;
  }
}

/** Auth switches for this app's role; starts with live behaviour until the server answers. */
export function useAuthConfig(supabase: SupabaseClient, role: 'a' | 'b') {
  const [config, setConfig] = useState<AuthConfig>(LIVE_AUTH_CONFIG);
  useEffect(() => {
    let alive = true;
    void loadAuthConfig(supabase, role).then((c) => { if (alive) setConfig(c); });
    return () => { alive = false; };
  }, [supabase, role]);
  return config;
}

let cachedDeviceHash: Promise<string | null> | null = null;

/**
 * SHA-256 of the Android ID (stable per app-signing key and device). Only the hash leaves the
 * phone. Used for duplicate/fake-account review, never shown to other users.
 */
export function deviceHash(): Promise<string | null> {
  cachedDeviceHash ??= (async () => {
    try {
      const raw = Platform.OS === 'android' ? Application.getAndroidId() : await Application.getIosIdForVendorAsync();
      return raw ? await sha256Hex(`opurnota-device:${raw}`) : null;
    } catch {
      return null;
    }
  })();
  return cachedDeviceHash;
}

export type PrecheckError =
  | 'invalid_phone' | 'international_disabled' | 'birth_date_required' | 'under_18' | 'already_registered' | 'device_limit';

export const GUARD_ERROR_BN: Record<string, string> = {
  invalid_phone: 'সঠিক ফোন নম্বর দিন',
  international_disabled: 'এই মুহূর্তে শুধু বাংলাদেশি নম্বর দিয়ে রেজিস্ট্রেশন করা যাচ্ছে',
  birth_date_required: 'জন্ম তারিখ দিন',
  under_18: 'অপূর্নতা শুধু ১৮ বছর বা তার বেশি বয়সীদের জন্য',
  already_registered: 'এই ফোন নম্বরে একটি একাউন্ট আছে, লগইন করুন',
  device_limit: 'এই ফোন থেকে আর নতুন একাউন্ট খোলা যাবে না। সাহায্যের জন্য সাপোর্টে জানান।',
  otp_required: 'ফোন নম্বর যাচাই (OTP) করা হয়নি',
  otp_disabled: 'OTP এখন বন্ধ আছে, আবার চেষ্টা করুন',
  otp_cooldown: 'একটু পরে আবার কোড চাইতে পারবেন',
  otp_daily_limit: 'আজ অনেকবার কোড চাওয়া হয়েছে। কাল আবার চেষ্টা করুন বা সাপোর্টে জানান।',
  otp_busy: 'এখন অনেকে কোড চাইছেন। কয়েক মিনিট পরে আবার চেষ্টা করুন।',
  sms_failed: 'SMS পাঠানো যায়নি। কিছুক্ষণ পর আবার চেষ্টা করুন।',
  wrong_code: 'কোড সঠিক নয়',
  expired: 'কোডের মেয়াদ শেষ, নতুন কোড নিন',
  too_many_attempts: 'অনেকবার ভুল কোড দেওয়া হয়েছে, নতুন কোড নিন',
  invalid_challenge: 'নতুন কোড নিন',
};

/** Server-side checks before signUp, so the user sees a clear reason. Missing RPC = live (no checks). */
export async function precheckRegistration(supabase: SupabaseClient, input: {
  identity: string; role: 'a' | 'b'; birthDate: string; device: string | null;
}): Promise<{ ok: true; otpRequired: boolean } | { ok: false; error: string }> {
  const { data, error } = await supabase.rpc('account_guard_precheck', {
    p_identity: input.identity, p_role: input.role, p_birth_date: input.birthDate, p_device_hash: input.device,
  });
  if (error) {
    if (error.code === 'PGRST202' || /does not exist|could not find/i.test(error.message)) return { ok: true, otpRequired: false };
    return { ok: false, error: error.message };
  }
  const result = data as { ok: boolean; error?: string; otp_required?: boolean };
  return result.ok ? { ok: true, otpRequired: !!result.otp_required } : { ok: false, error: result.error ?? 'invalid_phone' };
}

export async function requestRegistrationOtp(supabase: SupabaseClient, input: {
  identity: string; role: 'a' | 'b'; device: string | null;
}): Promise<{ ok: true; challengeId: string; sandboxCode?: string } | { ok: false; error: string }> {
  const { data, error } = await supabase.functions.invoke('registration-otp', {
    body: { identity: input.identity, role: input.role, device_hash: input.device },
  });
  if (error) {
    let code = 'sms_failed';
    try {
      const body = await (error as { context?: Response }).context?.json() as { error?: string } | undefined;
      if (body?.error) code = body.error;
    } catch { /* keep generic */ }
    return { ok: false, error: code };
  }
  const result = data as { challenge_id: string; sandbox_code?: string };
  return { ok: true, challengeId: result.challenge_id, sandboxCode: result.sandbox_code };
}

export async function verifyRegistrationOtp(supabase: SupabaseClient, challengeId: string, code: string):
  Promise<{ ok: true; ticket: string } | { ok: false; error: string; attemptsLeft?: number }> {
  const { data, error } = await supabase.rpc('account_guard_otp_verify', { p_challenge_id: challengeId, p_code: code });
  if (error) return { ok: false, error: 'invalid_challenge' };
  const result = data as { ok: boolean; ticket?: string; error?: string; attempts_left?: number };
  return result.ok && result.ticket
    ? { ok: true, ticket: result.ticket }
    : { ok: false, error: result.error ?? 'wrong_code', attemptsLeft: result.attempts_left };
}

/** After login: lets admin see accounts that share a phone. Silent; missing RPC is ignored. */
export async function recordDevice(supabase: SupabaseClient): Promise<void> {
  const hash = await deviceHash();
  if (!hash) return;
  await supabase.rpc('account_guard_record_device', { p_device_hash: hash, p_platform: Platform.OS === 'ios' ? 'ios' : Platform.OS === 'web' ? 'web' : 'android' })
    .then(() => undefined, () => undefined);
}
