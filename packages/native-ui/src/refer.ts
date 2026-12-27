import AsyncStorage from '@react-native-async-storage/async-storage';
import { normalizeBanglaDigits } from '@opurnota/shared-core';

/** Refer links: opurnota.app/r/<6-digit code> (Guest registration) and opurnota.app/r/<code>/listener (Listener registration). */
export const REFER_HOST = 'https://opurnota.app';
export const referLink = (code: string, kind: 'guest' | 'listener') => `${REFER_HOST}/r/${code}${kind === 'listener' ? '/listener' : ''}`;

/** Parses a refer link path. Returns the code and the registration role the link is for, or null. */
export function parseReferPath(path: string): { code: string; role: 'a' | 'b' } | null {
  const m = /^\/r\/(\d{6})(?:\/(guest|listener))?\/?$/.exec(path);
  return m ? { code: m[1] ?? '', role: m[2] === 'listener' ? 'b' : 'a' } : null;
}

export const cleanCode = (value: string) => normalizeBanglaDigits(value).replace(/\D/g, '').slice(0, 6);

const messages: Record<string, string> = {
  refer_invalid_code: 'কোডটি সঠিক নয়। আবার দেখে লিখুন।',
  refer_own_code: 'নিজের কোড নিজে ব্যবহার করা যায় না।',
  refer_guest_code_for_listener: 'এই কোডটি শ্রোতা রেজিস্ট্রেশনে চলবে না।',
  refer_account_too_old: 'রেফার কোড শুধু নতুন অ্যাকাউন্টে দেওয়া যায়।',
  refer_already_linked: 'আপনার রেফার আগেই যুক্ত হয়েছে। এটি বদলানো যায় না।',
  refer_circular: 'এই কোডটি আপনি ব্যবহার করতে পারবেন না।',
  refer_disabled: 'রেফার সিস্টেম এখন বন্ধ আছে।',
  refer_not_enough: 'রেফার থেকে পাওয়া টাকার চেয়ে বেশি তোলা যাবে না।',
};

export function referError(error: { message?: string } | null | undefined) {
  const text = error?.message ?? '';
  const key = Object.keys(messages).find((k) => text.includes(k));
  return (key ? messages[key] : undefined) ?? 'কাজটি করা যায়নি। আবার চেষ্টা করুন।';
}

/** True when the failure is the server's final answer (not a network problem), so a saved code can be dropped. */
export const referDefinitive = (error: { message?: string } | null | undefined) => /refer_/.test(error?.message ?? '');

export type ReferInfo = {
  enabled: boolean; role: 'a' | 'b'; code: string; referrer: { name: string; since: string } | null; can_set: boolean;
  today_paisa: number; month_paisa: number; total_paisa: number; guests: number; listeners: number;
  withdrawable_paisa: number | null;
};
export type ReferHistoryRow = { id: string; name: string | null; role: 'a' | 'b'; at: string; paisa: number; reversed: boolean };

/** Result of linking the referrer right after registration (the web "account created" page reads it). */
const resultKey = 'opurnota.refer.last.v1';
export type ReferResult = { ok: true; name: string } | { ok: false; error: string };
export const saveReferResult = (value: ReferResult) => AsyncStorage.setItem(resultKey, JSON.stringify(value)).catch(() => {});
export async function takeReferResult(): Promise<ReferResult | null> {
  try {
    const raw = await AsyncStorage.getItem(resultKey);
    await AsyncStorage.removeItem(resultKey);
    return raw ? JSON.parse(raw) as ReferResult : null;
  } catch { return null; }
}
