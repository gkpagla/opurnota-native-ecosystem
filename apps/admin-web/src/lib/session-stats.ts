'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { getSupabase } from '@/src/lib/supabase';

export type StatKind = 'audio' | 'video' | 'friendly' | 'free' | 'bonus';
export const STAT_KINDS: StatKind[] = ['audio', 'video', 'friendly', 'free', 'bonus'];
export const STAT_TITLES: Record<StatKind, string> = {
  audio: 'Audio Session', video: 'Video Session', friendly: 'Session Packages', free: 'Free Session', bonus: 'Bonus & Task',
};

export interface MediaStat {
  seconds: number; sessions: number; free_seconds: number;
  guest_paisa: number; listener_paisa: number; platform_paisa: number;
}
export interface SessionStats {
  audio: MediaStat; video: MediaStat; friendly: MediaStat;
  free: { seconds: number; sessions: number; guests: number; listener_paisa: number; platform_paisa: number };
  bonus: { paisa: number; count: number; refer_paisa: number; task_paisa: number };
}
export interface PackageStat { id: string; name: string; sessions: number; seconds: number }

export interface SessionRow {
  at: string; guest_name: string | null; listener_name: string | null; kind?: string; type?: string;
  seconds?: number; free_seconds?: number; guest_paisa?: number; listener_paisa?: number;
  platform_paisa?: number | null; paisa?: number; booked?: boolean;
}

export type Period = 'today' | 'monthly' | 'custom' | 'all';
export interface Range { from: string | null; to: string | null }

const dhakaDay = (date: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
export const todayDhaka = () => dhakaDay(new Date());

export function rangeFor(period: Period, customFrom: string, customTo: string): Range | null {
  const today = todayDhaka();
  if (period === 'today') return { from: today, to: today };
  if (period === 'monthly') return { from: today.slice(0, 8) + '01', to: today };
  if (period === 'all') return { from: null, to: null };
  if (!customFrom || !customTo || customFrom > customTo) return null;
  return { from: customFrom, to: customTo };
}

export const minutes = (seconds: number) => Math.round((seconds || 0) / 60);
export const minutesLabel = (seconds: number) => `${minutes(seconds).toLocaleString('en-US')} min`;

/** Loads once when the page opens, and again only when refresh() is called. No polling. */
export function useSessionStats(range: Range | null) {
  const [data, setData] = useState<SessionStats | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const ticket = useRef(0);
  const key = range ? `${range.from}|${range.to}` : 'none';
  const refresh = useCallback(async () => {
    if (!range) { setData(null); setError(false); setLoading(false); return; }
    const mine = ++ticket.current;
    setLoading(true);
    try {
      const { data: result, error: failure } = await getSupabase().rpc('admin_session_stats', { p_from: range.from, p_to: range.to });
      if (mine !== ticket.current) return;
      if (failure || !result || !result.audio) { setError(true); } else { setError(false); setData(result as SessionStats); setUpdatedAt(new Date()); }
    } catch {
      if (mine === ticket.current) setError(true);
    } finally {
      if (mine === ticket.current) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => { void refresh(); }, [refresh]);
  return { data, error, loading, refresh, updatedAt };
}

export const PAGE_SIZE = 20;

export async function loadSessionRows(kind: StatKind, range: Range, offset: number) {
  const { data, error } = await getSupabase().rpc('admin_session_list', {
    p_kind: kind, p_from: range.from, p_to: range.to, p_limit: PAGE_SIZE, p_offset: offset,
  });
  if (error || !data || !Array.isArray(data.rows)) throw new Error('load failed');
  return data as { total: number; rows: SessionRow[]; packages?: PackageStat[] };
}

const clock = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true, timeZone: 'Asia/Dhaka' });
export const clockLabel = (d: Date) => clock.format(d);
