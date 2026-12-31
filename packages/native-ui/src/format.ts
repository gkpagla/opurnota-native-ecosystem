import { taka } from '@opurnota/shared-core';

export { taka };

const bnCount = new Intl.NumberFormat('bn-BD', { maximumFractionDigits: 2 });
const bnDate = new Intl.DateTimeFormat('bn-BD', { dateStyle: 'medium', timeZone: 'Asia/Dhaka' });
const bnDateTime = new Intl.DateTimeFormat('bn-BD', { dateStyle: 'medium', timeZone: 'Asia/Dhaka' });
const bnTime = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Dhaka' });

export const count = (n: number) => bnCount.format(n);
export const formatDate = (iso: string) => bnDate.format(new Date(iso));
export const formatDateTime = (iso: string) => `${bnDateTime.format(new Date(iso))} · ${bnTime.format(new Date(iso))}`;
export const formatTime = (iso: string) => bnTime.format(new Date(iso));

export function formatDuration(seconds: number) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  if (m === 0) return `${count(s)} সেকেন্ড`;
  return s === 0 ? `${count(m)} মিনিট` : `${count(m)} মিনিট ${count(s)} সেকেন্ড`;
}

/** Today's date (YYYY-MM-DD) in Bangladesh time, as the live daily free-time reset uses. */
export function dhakaToday() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const part = (type: 'year' | 'month' | 'day') => parts.find((item) => item.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

function micros(value: string) {
  const fraction = value.match(/\.(\d+)/)?.[1] ?? '';
  return Date.parse(value) * 1000 + Number(fraction.padEnd(6, '0').slice(3, 6));
}

/** Connected seconds of a closed dispatch, computed exactly as the live web history does. */
export function connectedSeconds(call: { media_at: string | null; stop_at: string | null; closed_at: string | null } | undefined) {
  if (!call?.media_at || !call.closed_at) return null;
  const closed = micros(call.closed_at);
  const end = call.stop_at ? Math.min(micros(call.stop_at), closed) : closed;
  const seconds = Math.floor((end - micros(call.media_at)) / 1_000_000);
  return Number.isFinite(seconds) ? Math.max(0, seconds) : null;
}

export const ledgerKinds: Record<string, string> = {
  deposit: 'টাকা জমা', charge: 'সেশন ফি', earning: 'সেশন আয়', adjustment: 'অ্যাডমিন জমা',
  withdrawal: 'উত্তোলন', refund: 'টাকা ফেরত', bonus: 'মাসিক উপহার',
};

/** Stored ledger notes keep the old word "কল"; show "সেশন" on screen only (stored rows and server matching stay as they are). */
export const sessionLabel = (s: string) => s.replace(/কল চার্জ/g, 'সেশন চার্জ').replace(/কল থেকে আয়/g, 'সেশন থেকে আয়').replace(/ভিডিও কল চ্যাট মেসেজ/g, 'ভিডিও সেশন চ্যাট মেসেজ');
