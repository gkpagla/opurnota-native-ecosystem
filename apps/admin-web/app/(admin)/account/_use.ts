'use client';
import { useCallback, useEffect, useState } from 'react';
import { loadOverview, periodRange, type Overview, type PeriodKey } from '@/src/lib/account';

/** Loads the overview once per period change. No polling. */
export function useOverview() {
  const [period, setPeriod] = useState<PeriodKey>('month');
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async (k: PeriodKey) => {
    setData(null); setError('');
    const r = await loadOverview(periodRange(k === 'custom' ? 'month' : k).from, periodRange(k === 'custom' ? 'month' : k).to);
    if (r.ok) setData(r.data); else setError(r.message);
  }, []);
  useEffect(() => { void load(period); }, [period, load]);
  return { period, setPeriod, data, error };
}
