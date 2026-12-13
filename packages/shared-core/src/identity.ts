export const PHONE_REGEX = /^01\d{9}$/;
export const PIN_REGEX = /^\d{6}$/;

export type Sha256HexFn = (input: string) => Promise<string>;

/**
 * Exact live parity identity mapping:
 * BD mobile number (01XXXXXXXXX) -> internal Supabase auth email.
 */
export function phoneToEmail(phone: string): string {
  const cleaned = phone.trim();
  if (!PHONE_REGEX.test(cleaned)) {
    throw new Error('Invalid Bangladeshi 11-digit phone number.');
  }
  return `${cleaned}@kothabolar.app`;
}

async function defaultSha256Hex(input: string): Promise<string> {
  if (typeof globalThis.crypto?.subtle === 'undefined') {
    throw new Error('Web Crypto subtle API unavailable; pass a native sha256Hex implementation.');
  }
  const bytes = new TextEncoder().encode(input);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Exact live parity password derivation:
 * SHA-256("kothabolar:${phone}:${pin}") hex digest.
 * Accepts an optional native sha256Hex helper for React Native environments without crypto.subtle.
 */
export async function pinToPassword(
  phone: string,
  pin: string,
  sha256Hex: Sha256HexFn = defaultSha256Hex,
): Promise<string> {
  const cleanedPhone = phone.trim();
  const cleanedPin = pin.trim();
  if (!PHONE_REGEX.test(cleanedPhone)) {
    throw new Error('Invalid Bangladeshi 11-digit phone number.');
  }
  if (!PIN_REGEX.test(cleanedPin)) {
    throw new Error('PIN must be exactly 6 digits.');
  }
  return sha256Hex(`kothabolar:${cleanedPhone}:${cleanedPin}`);
}

export function normalizeBanglaDigits(raw: string): string {
  return raw.replace(/[০-৯]/g, (digit) => String(digit.charCodeAt(0) - 0x09e6));
}
