import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { dhakaDay, type BookingStatus, type SessionMedia, type SlotMode, type SlotStatus } from '@opurnota/shared-core';
import { count, formatDateTime, formatTime } from '../format';
import { Banner } from '../ui';
import { getBookingAdapter } from './adapter';

/** Current time, refreshed on an interval, for countdowns. */
export function useNow(everyMs = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(t);
  }, [everyMs]);
  return now;
}

export const slotStatusLabel: Record<SlotStatus, string> = {
  available: 'খালি আছে', booked: 'বুক হয়েছে', active: 'চলছে', completed: 'শেষ', cancelled: 'বাতিল',
};
export const bookingStatusLabel: Record<BookingStatus, string> = {
  confirmed: 'নিশ্চিত', active: 'চলছে', completed: 'শেষ', cancelled: 'বাতিল', listener_no_show: 'শ্রোতা আসেননি (টাকা ফেরত)', both_no_show: 'কেউ যোগ দেননি',
};
export const modeLabel: Record<SlotMode, string> = { audio: 'শুধু অডিও', audio_video: 'অডিও + ভিডিও' };
export const mediaLabel: Record<SessionMedia, string> = { audio: 'অডিও সেশন', video: 'ভিডিও সেশন' };

export const at = (ms: number) => formatDateTime(new Date(ms).toISOString());
export const clock = (ms: number) => formatTime(new Date(ms).toISOString());

/** 1:05:09 style countdown in Bengali digits. */
export function countdown(seconds: number) {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const pad = (n: number) => count(n).padStart(2, '০');
  return h > 0 ? `${count(h)}:${pad(m)}:${pad(s % 60)}` : `${pad(m)}:${pad(s % 60)}`;
}

/** Next n Dhaka dates as [YYYY-MM-DD, label]. */
export function nextDays(n: number, now = Date.now()): [string, string][] {
  const fmt = new Intl.DateTimeFormat('bn-BD', { timeZone: 'Asia/Dhaka', weekday: 'short', day: 'numeric', month: 'short' });
  return Array.from({ length: n }, (_, i) => {
    const ms = now + i * 86_400_000;
    return [dhakaDay(ms), i === 0 ? 'আজ' : i === 1 ? 'আগামীকাল' : fmt.format(new Date(ms))];
  });
}

/** Shown on every booking screen while only demo data exists. */
export function DemoBanner() {
  if (getBookingAdapter().kind === 'live') return null;
  return (
    <View>
      <Banner tone="info" text="বুকিং ফিচারটি এখন পরীক্ষামূলক। এখানের স্লট, রেট ও ব্যালেন্স নমুনা তথ্য, আসল টাকা কাটা হয় না।" />
    </View>
  );
}
