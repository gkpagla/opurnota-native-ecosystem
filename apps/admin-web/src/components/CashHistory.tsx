'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { RequirePermission } from './AdminShell';
import { dhakaTime, taka } from '@/src/lib/format';
import { getSupabase } from '@/src/lib/supabase';
import { Button, Card, cx, Notice } from '@/src/ui/primitives';
import { BackLink } from '../lib/nav';
import { useKeptState } from '../lib/nav';

type Row = { id: string; name: string; phone: string | null; paisa: number; method: string | null; trx: string | null; sender: string | null; requested: string; decided: string | null; by: string | null; how: 'auto' | 'notif' | 'hand' };
const M: Record<string, string> = { bkash: 'বিকাশ', nagad: 'নগদ', rocket: 'রকেট' };
const HOW: Record<Row['how'], string> = { auto: 'সম্পূর্ণ অটো', notif: 'অটো (নোটিফিকেশন)', hand: 'অ্যাডমিন হাতে' };

export function CashHistory() {
  return <RequirePermission permission="payouts.read"><Page /></RequirePermission>;
}

function Page() {
  const [status, setStatus] = useKeptState<'approved' | 'rejected'>('status', 'approved');
  const [offset, setOffset] = useKeptState('offset', 0);
  const [rows, setRows] = useState<Row[]>();
  const [total, setTotal] = useState(0);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setRows(undefined); setError('');
    const r = await getSupabase().rpc('admin_cash_history', { p_status: status, p_offset: offset });
    if (r.error) { setError('তালিকা আনা যায়নি।'); setRows([]); return; }
    const d = r.data as { rows: Row[]; total: number };
    setRows(d.rows); setTotal(d.total);
  }, [status, offset]);
  useEffect(() => { void load(); }, [load]);
  return <div className="mx-auto grid max-w-xl gap-3">
    <div className="flex items-center gap-2">
      <BackLink fallback="/payouts" aria-label="ফিরে যান" className="grid size-9 place-items-center rounded-xl bg-surface-2 text-primary-ink">‹</BackLink>
      <h1 className="text-xl font-bold">ডিপোজিটের তালিকা</h1>
    </div>
    <div className="inline-flex w-fit rounded-xl border border-line bg-surface p-1">
      {([['approved', 'অনুমোদিত'], ['rejected', 'বাতিল']] as const).map(([v, l]) => <button key={v} type="button" aria-pressed={status === v}
        onClick={() => { setStatus(v); setOffset(0); }}
        className={cx('rounded-lg px-4 py-2 text-sm font-semibold', status === v ? 'bg-surface-3 text-ink' : 'text-ink-soft')}>{l}</button>)}
    </div>
    {error && <Notice tone="warn">{error}</Notice>}
    {rows && !rows.length && !error && <p className="text-sm text-ink-soft">কিছু নেই।</p>}
    {rows?.map(r => <Card key={r.id} className="grid gap-1">
      <div className="flex items-center justify-between gap-2"><b className="text-lg">{taka(r.paisa)}</b>
        {status === 'approved' && <span className={cx('rounded-full px-2 py-0.5 text-xs font-bold', r.how === 'hand' ? 'bg-amber-500/15 text-amber-500' : 'bg-green-500/15 text-green-500')}>{HOW[r.how]}</span>}</div>
      <div className="text-sm"><b>{r.name || 'ইউজার'}</b>{r.phone ? ` · ${r.phone}` : ''}</div>
      <div className="text-sm text-ink-soft">{r.method ? (M[r.method] ?? r.method) : '—'}{r.trx ? <> · আইডি <span className="select-all">{r.trx}</span></> : ''}</div>
      {r.sender && <div className="text-sm text-ink-soft">যে নম্বর থেকে এসেছে: {r.sender}</div>}
      <div className="text-xs text-ink-soft">অনুরোধ: {dhakaTime(r.requested)}{r.decided ? ` · সিদ্ধান্ত: ${dhakaTime(r.decided)}` : ''}</div>
      {r.by && <div className="text-xs text-ink-soft">অনুমোদন/সিদ্ধান্ত: {r.by}</div>}
    </Card>)}
    {(offset > 0 || total > offset + 25) && <div className="flex justify-between">
      <Button variant="secondary" disabled={offset === 0} onClick={() => setOffset(offset - 25)}>আগের</Button>
      <Button variant="secondary" disabled={total <= offset + 25} onClick={() => setOffset(offset + 25)}>পরের</Button>
    </div>}
  </div>;
}
