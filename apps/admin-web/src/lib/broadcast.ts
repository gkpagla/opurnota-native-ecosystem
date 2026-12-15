'use client';

import { getSupabase, isMissingFunction } from './supabase';

/** Broadcast admin RPCs (supabase/sandbox/migrations/20261219000000_admin_broadcast.sql). */
export type Loaded<T> = { state: 'ok'; data: T } | { state: 'missing' } | { state: 'error'; message: string };

async function call<T>(fn: string, args?: Record<string, unknown>): Promise<Loaded<T>> {
  const { data, error } = await getSupabase().rpc(fn, args);
  if (isMissingFunction(error)) return { state: 'missing' };
  if (error) return { state: 'error', message: error.message };
  return { state: 'ok', data: data as T };
}

export interface BroadcastSettings { enabled: boolean; minGapMinutes: number; guestDevices: number; listenerDevices: number }
export interface BroadcastRow {
  id: string; audience: 'guest' | 'listener'; title: string; body: string; image_url: string | null;
  scheduled_at: string; status: 'scheduled' | 'sending' | 'sent' | 'cancelled' | 'failed';
  sent_at: string | null; sent_count: number; failed_count: number;
}

export const getBroadcastSettings = () => call<BroadcastSettings>('admin_broadcast_settings');
export const setBroadcastSettings = (enabled: boolean, minGap: number, reason: string) =>
  call<null>('admin_broadcast_set_settings', { p_enabled: enabled, p_min_gap_minutes: minGap, p_reason: reason });
export const listBroadcasts = () => call<BroadcastRow[]>('admin_broadcast_list', { p_limit: 50 });
export const cancelBroadcast = (id: string, reason: string) => call<null>('admin_broadcast_cancel', { p_id: id, p_reason: reason });

/** scheduledAt null = send now: row is created due, then the sender function is called with the admin's own session. */
export async function createBroadcast(a: {
  audience: 'guest' | 'listener'; title: string; body: string; imageUrl: string; scheduledAt: string | null; reason: string;
}): Promise<Loaded<{ id: string }>> {
  const id = crypto.randomUUID();
  const r = await call<unknown>('admin_broadcast_create', {
    p_id: id, p_audience: a.audience, p_title: a.title, p_body: a.body, p_image_url: a.imageUrl || null,
    p_scheduled_at: a.scheduledAt, p_reason: a.reason,
  });
  if (r.state !== 'ok') return r;
  if (!a.scheduledAt) {
    const { error } = await getSupabase().functions.invoke('native-broadcast', { body: { id } });
    if (error) return { state: 'error', message: 'সংরক্ষিত হয়েছে, কিন্তু এখনই পাঠানো যায়নি: ' + error.message };
  }
  return { state: 'ok', data: { id } };
}
