'use client';
import { useEffect, useMemo, useState } from 'react';
import type { WithdrawPaid } from '@/src/lib/account';
import { dhakaToday, monthStart } from '@/src/lib/finance';
import { periodRange, rpc, type PeriodKey } from '@/src/lib/account';

/** A page can open on the period the admin tapped from: ?p=today|month|last|custom (&from=&to=). */
function readInitialPeriod(): { period: PeriodKey; custom: { from: string; to: string } } {
  const base = { period: 'month' as PeriodKey, custom: { from: monthStart(dhakaToday()), to: dhakaToday() } };
  if (typeof window === 'undefined') return base;
  const q = new URLSearchParams(window.location.search);
  const p = q.get('p');
  if (p === 'today' || p === 'month' || p === 'last') return { ...base, period: p };
  const f = q.get('from'); const t = q.get('to');
  if (p === 'custom' && f && t && /^\d{4}-\d{2}-\d{2}$/.test(f) && /^\d{4}-\d{2}-\d{2}$/.test(t)) return { period: 'custom', custom: { from: f, to: t } };
  return base;
}

/** Query string that carries a period to a detail page. */
export function periodQuery(period: PeriodKey, custom: { from: string; to: string }): string {
  return period === 'custom' ? `p=custom&from=${custom.from}&to=${custom.to}` : `p=${period}`;
}

/** Period selection (Today / This month / Last month / Custom) and one RPC call per change. No polling. */
export function usePeriodData<T>(fn: string) {
  const init = readInitialPeriod();
  const [period, setPeriod] = useState<PeriodKey>(init.period);
  const [custom, setCustom] = useState(init.custom);
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  const range = useMemo(() => (period === 'custom' ? custom : periodRange(period)), [period, custom]);
  const valid = !!range.from && !!range.to && range.from <= range.to && range.to <= dhakaToday();
  useEffect(() => {
    if (!valid || !fn) return;
    let on = true; if (tick === 0) setData(null); setError('');
    void rpc<T>(fn, { p_from: range.from, p_to: range.to }).then((r) => { if (!on) return; if (r.ok) setData(r.data); else setError(r.message); });
    return () => { on = false; };
  }, [fn, range.from, range.to, valid, tick]);
  return { period, setPeriod, custom, setCustom, range, data, error, reload: () => setTick((t) => t + 1) };
}
export const useOverview = () => usePeriodData<import('@/src/lib/account').Overview>('admin_account_overview');

/** Withdraw-paid totals for the period that a page already shows (one light call per change, no rows). */
export function useWithdrawPaid(range: { from: string; to: string }, limit = 0) {
  const [data, setData] = useState<WithdrawPaid | null>(null);
  useEffect(() => {
    if (!range.from || !range.to || range.from > range.to || range.to > dhakaToday()) return;
    let on = true; setData(null);
    void rpc<WithdrawPaid>('admin_account_withdraw_paid', { p_from: range.from, p_to: range.to, p_limit: limit }).then((r) => { if (on && r.ok) setData(r.data); });
    return () => { on = false; };
  }, [range.from, range.to, limit]);
  return data;
}
