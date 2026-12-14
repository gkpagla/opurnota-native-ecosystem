import type { SupabaseClient } from '@supabase/supabase-js';
import { Passkey, type PasskeyCreateRequest, type PasskeyGetRequest } from 'react-native-passkey';

/**
 * Passkey login through Supabase Auth's passkey API (the same one the live website uses), with the
 * Android Credential Manager doing the WebAuthn part instead of the browser.
 *
 * Needs, before Admin turns ON `auth.native_passkey_enabled` (see docs/native/auth-passkey-international.md):
 *  1. https://<passkey RP domain>/.well-known/assetlinks.json listing app.opurnota.guest and
 *     app.opurnota.listener with their release signing SHA-256.
 *  2. The Android origins (android:apk-key-hash:...) allowed in Supabase Auth passkey settings.
 */
export function passkeySupported(): boolean {
  try {
    return Passkey.isSupported();
  } catch {
    return false;
  }
}

/** Credential Manager JSON -> WebAuthn JSON shape Supabase verifies (type and extension results are required there). */
function toServerJson<T extends { id: string; rawId?: string; type?: string; clientExtensionResults?: object }>(c: T) {
  return { ...c, rawId: c.rawId ?? c.id, type: c.type ?? 'public-key', clientExtensionResults: c.clientExtensionResults ?? {} };
}

export type PasskeyResult = { ok: true } | { ok: false; cancelled: boolean };

const isCancel = (e: unknown) => /cancel|abort|UserCancelled|NoCredentials/i.test(String((e as { error?: string })?.error ?? e));

export async function signInWithNativePasskey(supabase: SupabaseClient): Promise<PasskeyResult> {
  try {
    const start = await supabase.auth.passkey.startAuthentication();
    if (start.error || !start.data) return { ok: false, cancelled: false };
    const credential = await Passkey.get(start.data.options as unknown as PasskeyGetRequest);
    const verify = await supabase.auth.passkey.verifyAuthentication({
      challengeId: start.data.challenge_id,
      credential: toServerJson(credential) as unknown as Parameters<typeof supabase.auth.passkey.verifyAuthentication>[0]['credential'],
    });
    return verify.error || !verify.data?.session ? { ok: false, cancelled: false } : { ok: true };
  } catch (e) {
    return { ok: false, cancelled: isCancel(e) };
  }
}

/** Adds a passkey to the signed-in account. */
export async function registerNativePasskey(supabase: SupabaseClient): Promise<PasskeyResult> {
  try {
    const start = await supabase.auth.passkey.startRegistration();
    if (start.error || !start.data) return { ok: false, cancelled: false };
    const credential = await Passkey.create(start.data.options as unknown as PasskeyCreateRequest);
    const verify = await supabase.auth.passkey.verifyRegistration({
      challengeId: start.data.challenge_id,
      credential: toServerJson(credential) as unknown as Parameters<typeof supabase.auth.passkey.verifyRegistration>[0]['credential'],
    });
    return verify.error ? { ok: false, cancelled: false } : { ok: true };
  } catch (e) {
    return { ok: false, cancelled: isCancel(e) };
  }
}

export async function listPasskeys(supabase: SupabaseClient) {
  const result = await supabase.auth.passkey.list();
  return result.error ? null : result.data;
}

export async function deletePasskey(supabase: SupabaseClient, passkeyId: string) {
  const result = await supabase.auth.passkey.delete({ passkeyId });
  return !result.error;
}
