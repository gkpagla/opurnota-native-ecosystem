'use client';

import { useEffect, useState } from 'react';
import { getSupabase } from '@/src/lib/supabase';

export interface LiveUser { id: string; nickname: string; role: 'a' | 'b' }
export interface LiveSession {
  id: string; guest_id: string; guest_name: string; listener_id: string;
  listener_name: string; media: string; started_at: string;
}
interface Snapshot { server_now: string; users: LiveUser[]; sessions: LiveSession[] }

export function useLiveMonitoring(enabled: boolean) {
  const [data, setData] = useState<Snapshot | null>(null);
  const [error, setError] = useState(false);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let pending = false;
    let offset = 0;
    async function refresh() {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const { data: result, error: failure } = await getSupabase().rpc('admin_live_monitoring');
        if (!active) return;
        if (failure || !result || !Array.isArray(result.users) || !Array.isArray(result.sessions)) {
          setError(true);
          setData(null);
          return;
        }
        const snapshot = result as Snapshot;
        offset = Date.parse(snapshot.server_now) - Date.now();
        setNow(Date.now() + offset);
        setData(snapshot);
        setError(false);
      } catch {
        if (active) { setError(true); setData(null); }
      } finally { pending = false; }
    }
    void refresh();
    const poll = window.setInterval(() => void refresh(), 10000);
    const clock = window.setInterval(() => setNow(Date.now() + offset), 1000);
    const visibility = () => { if (!document.hidden) void refresh(); };
    document.addEventListener('visibilitychange', visibility);
    return () => {
      active = false;
      window.clearInterval(poll);
      window.clearInterval(clock);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [enabled]);
  return { data, error, now };
}

export function elapsed(start: string, now: number) {
  const seconds = Math.max(0, Math.floor((now - Date.parse(start)) / 1000)) || 0;
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(n => String(n).padStart(2, '0')).join(':');
}
