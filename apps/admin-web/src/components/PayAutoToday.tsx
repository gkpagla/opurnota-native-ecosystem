'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { RequirePermission } from './AdminShell';
import { dhakaTime, taka } from '@/src/lib/format';
import { getSupabase } from '@/src/lib/supabase';
import { Card, Notice } from '@/src/ui/primitives';
import { BackLink } from '../lib/nav';

type Row = { request_id: string; method: string; paisa: number; trx: string; sender: string | null; name: string; phone: string | null; at: string; how: 'auto' | 'admin' | 'notif' };
const M: Record<string, string> = { bkash: 'বিকাশ', nagad: 'নগদ', rocket: 'রকেট' };
const HOW: Record<Row['how'], { t: string; c: string }> = {
  auto: { t: 'সম্পূর্ণ অটো', c: 'bg-green-500/15 text-green-500' },
  notif: { t: 'অটো (নোটিফিকেশন)', c: 'bg-green-500/15 text-green-500' },
  admin: { t: 'অ্যাডমিন অনুমোদন', c: 'bg-amber-500/15 text-amber-500' },
};

export function PayAutoToday() {
  return <RequirePermission permission="payouts.read"><Page /></RequirePermission>;
}

function Page() {
  const [rows, setRows] = useState<Row[]>();
  const [error, setError] = useState('');
  useEffect(() => {
    void (async () => {
      const r = await getSupabase().rpc('admin_pay_auto_today');
      if (r.error) setError('তালিকা আনা যায়নি।'); else setRows((r.data ?? []) as Row[]);
    })();
  }, []);
  const total = (rows ?? []).reduce((a, r) => a + r.paisa, 0);
  const auto = (rows ?? []).filter(r => r.how !== 'admin');
  const hand = (rows ?? []).filter(r => r.how === 'admin');
  return <div className="mx-auto grid max-w-xl gap-3">
    <div className="flex items-center gap-2">
      <BackLink fallback="/pay-auto" aria-label="ফিরে যান" className="grid size-9 place-items-center rounded-xl bg-surface-2 text-primary-ink">‹</BackLink>
      <h1 className="text-xl font-bold">আজকের অটো যোগ</h1>
    </div>
    {error && <Notice tone="warn">{error}</Notice>}
    {rows && <Card className="grid gap-1">
      <div className="flex justify-between"><span>মোট</span><b>{taka(total)} ({rows.length}টি)</b></div>
      <div className="flex justify-between text-sm text-ink-soft"><span>নিজে নিজে যোগ</span><span>{taka(auto.reduce((a, r) => a + r.paisa, 0))} ({auto.length}টি)</span></div>
      <div className="flex justify-between text-sm text-ink-soft"><span>অ্যাডমিন অনুমোদন করে</span><span>{taka(hand.reduce((a, r) => a + r.paisa, 0))} ({hand.length}টি)</span></div>
    </Card>}
    {rows && !rows.length && <p className="text-sm text-ink-soft">আজ এখনো কিছু যোগ হয়নি।</p>}
    {rows?.map(r => <Card key={r.request_id} className="grid gap-1">
      <div className="flex items-center justify-between gap-2"><b className="text-lg">{taka(r.paisa)}</b><span className={`rounded-full px-2 py-0.5 text-xs font-bold ${HOW[r.how].c}`}>{HOW[r.how].t}</span></div>
      <div className="text-sm"><b>{r.name || 'ইউজার'}</b>{r.phone ? ` · ${r.phone}` : ''}</div>
      <div className="text-sm text-ink-soft">{M[r.method] ?? r.method} · আইডি <span className="select-all">{r.trx}</span></div>
      {r.sender && <div className="text-sm text-ink-soft">যে নম্বর থেকে এসেছে: {r.sender}</div>}
      <div className="text-xs text-ink-soft">{dhakaTime(r.at)}</div>
    </Card>)}
  </div>;
}
