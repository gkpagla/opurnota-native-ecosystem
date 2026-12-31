'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { getSupabase } from '@/src/lib/supabase';
import { rangeFor, type Period } from '@/src/lib/session-stats';

export type BusyType = 'all' | 'audio' | 'video' | 'friendly';
export interface BusyHour { h: number; seconds: number; sessions: number; guest_paisa: number }
export interface BusyData { from: string; to: string; days: number; hours: BusyHour[] }

/** Hour h (0-23, Dhaka time) as "1–2 AM". */
export function hourName(h: number) {
  const f = (x: number) => { const n = x % 24; return `${n % 12 === 0 ? 12 : n % 12}`; };
  const ampm = (x: number) => (x % 24 < 12 ? 'AM' : 'PM');
  const a = ampm(h), b = ampm(h + 1);
  return a === b ? `${f(h)}–${f(h + 1)} ${a}` : `${f(h)} ${a}–${f(h + 1)} ${b}`;
}
export function hourTick(h: number) { return `${h % 12 === 0 ? 12 : h % 12}${h < 12 ? 'a' : 'p'}`; }

const EVERY = 5 * 60 * 1000;

/** Loads on open, on filter change and on refresh(). Today only: also every 5 minutes while the page is visible. */
export function useBusyHours(period: Period, from: string, to: string, type: BusyType) {
  const range = rangeFor(period, from, to);
  const key = range ? `${range.from}|${range.to}|${type}` : 'none';
  const [data, setData] = useState<BusyData | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const ticket = useRef(0);
  const last = useRef(0);
  const refresh = useCallback(async () => {
    if (!range) { setData(null); setError(false); setLoading(false); return; }
    const mine = ++ticket.current;
    setLoading(true);
    try {
      const { data: result, error: failure } = await getSupabase().rpc('admin_busy_hours', { p_from: range.from, p_to: range.to, p_kind: type });
      if (mine !== ticket.current) return;
      if (failure || !result || !Array.isArray(result.hours)) { setError(true); } else { setError(false); setData(result as BusyData); setUpdatedAt(new Date()); last.current = Date.now(); }
    } catch { if (mine === ticket.current) setError(true); }
    finally { if (mine === ticket.current) setLoading(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    if (period !== 'today') return;
    const tick = () => { if (!document.hidden && Date.now() - last.current >= EVERY - 1000) void refresh(); };
    const timer = window.setInterval(tick, 30000);
    document.addEventListener('visibilitychange', tick);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', tick); };
  }, [period, refresh]);
  return { data, error, loading, refresh, updatedAt };
}
