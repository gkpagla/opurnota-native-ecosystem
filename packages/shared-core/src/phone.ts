/**
 * Bangladesh + international phone numbers for Guest/Listener login.
 *
 * Identity rule (never changes for existing users):
 * - Bangladesh: identity is the live 11-digit `01XXXXXXXXX`, exactly as the live website uses it.
 *   `+8801…`, `8801…`, `008801…` and `1XXXXXXXXX` are all normalised to `01…`, so the same person
 *   always reaches the same account whatever format they type.
 * - International: identity is `00` + country code + national number (E.164 digits with the `+`
 *   written as the international `00` prefix), e.g. `+44 7911 123456` -> `00447911123456`.
 *   An international identity always starts with `00`, a Bangladesh one with `01`, so the two
 *   can never collide, and no live account is touched.
 *
 * The auth email is `<identity>@kothabolar.app` and the password is SHA-256 of
 * `kothabolar:<identity>:<pin>`: the same scheme as live, just with the new identity.
 */
import type { Sha256HexFn } from './identity';

// Same values as identity.ts (kept local so this file runs under `node --test` without a bundler).
const PHONE_REGEX = /^01\d{9}$/;
const PIN_REGEX = /^\d{6}$/;
const normalizeBanglaDigits = (raw: string) => raw.replace(/[০-৯]/g, (d) => String(d.charCodeAt(0) - 0x09e6));

export const IDENTITY_EMAIL_DOMAIN = 'kothabolar.app';
export const INTL_IDENTITY_REGEX = /^00[1-9]\d{6,14}$/;
export const BD_DIAL_CODE = '880';

export interface PhoneCountry {
  readonly iso: string;
  readonly dial: string;
  readonly nameBn: string;
  readonly nameEn: string;
  /** Allowed national significant number length (without trunk 0). */
  readonly min: number;
  readonly max: number;
  /** Country uses a leading trunk `0` in local format that is dropped in international format. */
  readonly trunkZero: boolean;
}

/**
 * Countries shown first in the picker (Bangladesh, then where most Bangladeshis abroad live).
 * Any other country works too: the user picks "অন্য দেশ" and types the full number with its code.
 */
export const PHONE_COUNTRIES: readonly PhoneCountry[] = [
  { iso: 'BD', dial: '880', nameBn: 'বাংলাদেশ', nameEn: 'Bangladesh', min: 10, max: 10, trunkZero: true },
  { iso: 'SA', dial: '966', nameBn: 'সৌদি আরব', nameEn: 'Saudi Arabia', min: 9, max: 9, trunkZero: true },
  { iso: 'AE', dial: '971', nameBn: 'সংযুক্ত আরব আমিরাত', nameEn: 'United Arab Emirates', min: 8, max: 9, trunkZero: true },
  { iso: 'QA', dial: '974', nameBn: 'কাতার', nameEn: 'Qatar', min: 8, max: 8, trunkZero: false },
  { iso: 'KW', dial: '965', nameBn: 'কুয়েত', nameEn: 'Kuwait', min: 8, max: 8, trunkZero: false },
  { iso: 'OM', dial: '968', nameBn: 'ওমান', nameEn: 'Oman', min: 8, max: 8, trunkZero: false },
  { iso: 'BH', dial: '973', nameBn: 'বাহরাইন', nameEn: 'Bahrain', min: 8, max: 8, trunkZero: false },
  { iso: 'MY', dial: '60', nameBn: 'মালয়েশিয়া', nameEn: 'Malaysia', min: 9, max: 10, trunkZero: true },
  { iso: 'SG', dial: '65', nameBn: 'সিঙ্গাপুর', nameEn: 'Singapore', min: 8, max: 8, trunkZero: false },
  { iso: 'GB', dial: '44', nameBn: 'যুক্তরাজ্য', nameEn: 'United Kingdom', min: 10, max: 10, trunkZero: true },
  { iso: 'US', dial: '1', nameBn: 'যুক্তরাষ্ট্র / কানাডা', nameEn: 'United States / Canada', min: 10, max: 10, trunkZero: false },
  { iso: 'IT', dial: '39', nameBn: 'ইতালি', nameEn: 'Italy', min: 9, max: 11, trunkZero: false },
  { iso: 'ES', dial: '34', nameBn: 'স্পেন', nameEn: 'Spain', min: 9, max: 9, trunkZero: false },
  { iso: 'PT', dial: '351', nameBn: 'পর্তুগাল', nameEn: 'Portugal', min: 9, max: 9, trunkZero: false },
  { iso: 'FR', dial: '33', nameBn: 'ফ্রান্স', nameEn: 'France', min: 9, max: 9, trunkZero: true },
  { iso: 'DE', dial: '49', nameBn: 'জার্মানি', nameEn: 'Germany', min: 7, max: 12, trunkZero: true },
  { iso: 'GR', dial: '30', nameBn: 'গ্রিস', nameEn: 'Greece', min: 10, max: 10, trunkZero: false },
  { iso: 'CY', dial: '357', nameBn: 'সাইপ্রাস', nameEn: 'Cyprus', min: 8, max: 8, trunkZero: false },
  { iso: 'MV', dial: '960', nameBn: 'মালদ্বীপ', nameEn: 'Maldives', min: 7, max: 7, trunkZero: false },
  { iso: 'JO', dial: '962', nameBn: 'জর্ডান', nameEn: 'Jordan', min: 8, max: 9, trunkZero: true },
  { iso: 'LB', dial: '961', nameBn: 'লেবানন', nameEn: 'Lebanon', min: 7, max: 8, trunkZero: true },
  { iso: 'BN', dial: '673', nameBn: 'ব্রুনাই', nameEn: 'Brunei', min: 7, max: 7, trunkZero: false },
  { iso: 'JP', dial: '81', nameBn: 'জাপান', nameEn: 'Japan', min: 9, max: 10, trunkZero: true },
  { iso: 'KR', dial: '82', nameBn: 'দক্ষিণ কোরিয়া', nameEn: 'South Korea', min: 8, max: 10, trunkZero: true },
  { iso: 'AU', dial: '61', nameBn: 'অস্ট্রেলিয়া', nameEn: 'Australia', min: 9, max: 9, trunkZero: true },
  { iso: 'IN', dial: '91', nameBn: 'ভারত', nameEn: 'India', min: 10, max: 10, trunkZero: true },
  { iso: 'PK', dial: '92', nameBn: 'পাকিস্তান', nameEn: 'Pakistan', min: 10, max: 10, trunkZero: true },
  { iso: 'NP', dial: '977', nameBn: 'নেপাল', nameEn: 'Nepal', min: 8, max: 10, trunkZero: true },
];

export type PhoneParseError =
  | 'empty'
  | 'invalid_bd'
  | 'invalid_length'
  | 'invalid_number'
  | 'unknown_country';

export type ParsedPhone =
  | { readonly ok: true; readonly kind: 'bd' | 'intl'; readonly identity: string; readonly e164: string; readonly country: PhoneCountry | null }
  | { readonly ok: false; readonly error: PhoneParseError };

export const PHONE_ERROR_BN: Record<PhoneParseError, string> = {
  empty: 'ফোন নম্বর দিন',
  invalid_bd: 'সঠিক বাংলাদেশি মোবাইল নম্বর দিন (যেমন 01712345678)',
  invalid_length: 'এই দেশের জন্য নম্বরের দৈর্ঘ্য সঠিক নয়',
  invalid_number: 'সঠিক ফোন নম্বর দিন',
  unknown_country: 'দেশের কোডসহ পুরো নম্বর দিন (যেমন +44 7911 123456)',
};

/** Keeps digits (Bangla digits converted) and one leading `+`. */
export function cleanPhoneInput(raw: string): string {
  const ascii = normalizeBanglaDigits(raw.trim());
  const plus = ascii.startsWith('+');
  const digits = ascii.replace(/\D/g, '');
  return plus ? `+${digits}` : digits;
}

export function findCountry(iso: string): PhoneCountry | null {
  return PHONE_COUNTRIES.find((c) => c.iso === iso.toUpperCase()) ?? null;
}

/** Longest listed dial code that prefixes these digits (country code + national number). */
function countryForDigits(digits: string): PhoneCountry | null {
  let best: PhoneCountry | null = null;
  for (const c of PHONE_COUNTRIES) {
    if (digits.startsWith(c.dial) && (!best || c.dial.length > best.dial.length)) best = c;
  }
  return best;
}

function bd(nsn: string): ParsedPhone {
  // nsn = national number without trunk 0, e.g. 1712345678
  const local = `0${nsn}`;
  if (!PHONE_REGEX.test(local)) return { ok: false, error: 'invalid_bd' };
  return { ok: true, kind: 'bd', identity: local, e164: `+${BD_DIAL_CODE}${nsn}`, country: findCountry('BD') };
}

function intl(country: PhoneCountry | null, ccAndNsn: string, nsnLength: number): ParsedPhone {
  if (country) {
    if (nsnLength < country.min || nsnLength > country.max) return { ok: false, error: 'invalid_length' };
  }
  const identity = `00${ccAndNsn}`;
  if (!INTL_IDENTITY_REGEX.test(identity)) return { ok: false, error: 'invalid_number' };
  return { ok: true, kind: 'intl', identity, e164: `+${ccAndNsn}`, country };
}

/** Parses a full international number written with `+` or `00`. */
function parseFullInternational(digits: string): ParsedPhone {
  if (digits.startsWith(BD_DIAL_CODE)) return bd(digits.slice(BD_DIAL_CODE.length));
  if (!/^[1-9]/.test(digits)) return { ok: false, error: 'invalid_number' };
  const country = countryForDigits(digits);
  if (!country) {
    // Unlisted country: accept any E.164 length (8..15 digits incl. country code).
    if (digits.length < 8 || digits.length > 15) return { ok: false, error: 'invalid_number' };
    return intl(null, digits, digits.length);
  }
  let nsn = digits.slice(country.dial.length);
  if (country.trunkZero && nsn.startsWith('0')) nsn = nsn.slice(1);
  return intl(country, `${country.dial}${nsn}`, nsn.length);
}

/**
 * Parse what the user typed, with the country chosen in the picker (`BD` by default).
 * Country `OTHER` means the user must type the full number with `+` / `00` and country code.
 */
export function parsePhone(raw: string, countryIso = 'BD'): ParsedPhone {
  const cleaned = cleanPhoneInput(raw);
  if (cleaned === '' || cleaned === '+') return { ok: false, error: 'empty' };
  if (cleaned.startsWith('+')) return parseFullInternational(cleaned.slice(1));
  if (cleaned.startsWith('00')) return parseFullInternational(cleaned.slice(2));

  const country = countryIso.toUpperCase() === 'OTHER' ? null : findCountry(countryIso);
  if (!country) return { ok: false, error: 'unknown_country' };

  if (country.iso === 'BD') {
    if (cleaned.startsWith(BD_DIAL_CODE)) return bd(cleaned.slice(BD_DIAL_CODE.length));
    if (cleaned.startsWith('0')) return bd(cleaned.slice(1));
    return bd(cleaned);
  }
  // Number already starts with the country code (e.g. 447911123456 with UK picked).
  if (cleaned.startsWith(country.dial)) {
    const rest = cleaned.slice(country.dial.length);
    const restNsn = country.trunkZero && rest.startsWith('0') ? rest.slice(1) : rest;
    if (restNsn.length >= country.min && restNsn.length <= country.max) {
      return intl(country, `${country.dial}${restNsn}`, restNsn.length);
    }
  }
  const nsn = country.trunkZero && cleaned.startsWith('0') ? cleaned.slice(1) : cleaned;
  return intl(country, `${country.dial}${nsn}`, nsn.length);
}

export function isPhoneIdentity(identity: string): boolean {
  return PHONE_REGEX.test(identity) || INTL_IDENTITY_REGEX.test(identity);
}

export function isInternationalIdentity(identity: string): boolean {
  return INTL_IDENTITY_REGEX.test(identity);
}

/** `01…` or `00…` identity -> internal auth email. BD output is byte-identical to live `phoneToEmail`. */
export function identityToEmail(identity: string): string {
  if (!isPhoneIdentity(identity)) throw new Error('Invalid phone identity.');
  return `${identity}@${IDENTITY_EMAIL_DOMAIN}`;
}

/** Internal auth email -> identity, or null for any other email (e.g. admin accounts). */
export function identityFromEmail(email: string | null | undefined): string | null {
  if (!email) return null;
  const [local, domain, ...rest] = email.split('@');
  if (rest.length || domain !== IDENTITY_EMAIL_DOMAIN || !local || !isPhoneIdentity(local)) return null;
  return local;
}

/** Display form: BD stays `01…` (as live), international shows `+<digits>`. */
export function identityToDisplay(identity: string): string {
  return isInternationalIdentity(identity) ? `+${identity.slice(2)}` : identity;
}

/** Value stored in profile metadata `phone`: BD as live (`01…`), international as E.164 (`+…`). */
export function identityToProfilePhone(identity: string): string {
  return identityToDisplay(identity);
}

/** Same derivation as live `pinToPassword`, for BD or international identity. */
export async function identityPinToPassword(identity: string, pin: string, sha256Hex: Sha256HexFn): Promise<string> {
  if (!isPhoneIdentity(identity)) throw new Error('Invalid phone identity.');
  const cleanedPin = pin.trim();
  if (!PIN_REGEX.test(cleanedPin)) throw new Error('PIN must be exactly 6 digits.');
  return sha256Hex(`kothabolar:${identity}:${cleanedPin}`);
}

// ---------------------------------------------------------------------------------------------
// 18+ check
// ---------------------------------------------------------------------------------------------

export const MIN_AGE_YEARS = 18;

/** Parses `YYYY-MM-DD` (Bangla digits allowed) into a real calendar date, or null. */
export function parseBirthDate(raw: string): { year: number; month: number; day: number } | null {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(normalizeBanglaDigits(raw.trim()));
  if (!m) return null;
  const year = Number(m[1]); const month = Number(m[2]); const day = Number(m[3]);
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
  if (year < 1900) return null;
  return { year, month, day };
}

/** Whole years between birth date and `today` (`YYYY-MM-DD` in Asia/Dhaka). */
export function ageInYears(birth: { year: number; month: number; day: number }, today: { year: number; month: number; day: number }): number {
  let age = today.year - birth.year;
  if (today.month < birth.month || (today.month === birth.month && today.day < birth.day)) age -= 1;
  return age;
}

/** Today's date in Bangladesh time. */
export function dhakaToday(nowMs = Date.now()): { year: number; month: number; day: number } {
  const d = new Date(nowMs + 6 * 3600_000);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

export type BirthDateCheck = { ok: true; iso: string } | { ok: false; error: 'invalid_date' | 'under_18' | 'future' };

export function checkBirthDate(raw: string, nowMs = Date.now()): BirthDateCheck {
  const birth = parseBirthDate(raw);
  if (!birth) return { ok: false, error: 'invalid_date' };
  const today = dhakaToday(nowMs);
  const age = ageInYears(birth, today);
  if (age < 0 || (age === 0 && (birth.month > today.month || (birth.month === today.month && birth.day > today.day)))) {
    return { ok: false, error: 'future' };
  }
  if (age < MIN_AGE_YEARS) return { ok: false, error: 'under_18' };
  const pad = (n: number) => String(n).padStart(2, '0');
  return { ok: true, iso: `${birth.year}-${pad(birth.month)}-${pad(birth.day)}` };
}
