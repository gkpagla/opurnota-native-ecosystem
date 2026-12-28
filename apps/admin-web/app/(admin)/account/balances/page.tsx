'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { RequirePermission } from '@/src/components/AdminShell';
import { AppPage, Group, Hero, MiniStat, Seg } from '@/src/components/AccountParts';
import { rpc, type Balances } from '@/src/lib/account';
import { dhakaTime, taka } from '@/src/lib/format';
import { Button, Notice } from '@/src/ui/primitives';

type Role = 'guest' | 'listener';
const PAGE = 50;

export default function Page() {
  return <RequirePermission permission="finance.read"><Suspense><Balances /></Suspense></RequirePermission>;
}

function Balances() {
  const q = useSearchParams().get('tab');
  const [role, setRole] = useState<Role>(q === 'listener' ? 'listener' : 'guest');
  const [highest, setHighest] = useState(false);
  const [d, setD] = useState<Balances | null>(null);
  const [error, setError] = useState('');
  const [more, setMore] = useState(false);
  const sort = highest ? 'highest' : 'recent';
  useEffect(() => {
    let on = true; setD(null); setError('');
    void rpc<Balances>('admin_account_balances', { p_role: role, p_sort: sort, p_limit: PAGE, p_offset: 0 }).then((r) => { if (on) { if (r.ok) setD(r.data); else setError(r.message); } });
    return () => { on = false; };
  }, [role, sort]);
  async function loadMore() {
    if (!d) return;
    setMore(true);
    const r = await rpc<Balances>('admin_account_balances', { p_role: role, p_sort: sort, p_limit: PAGE, p_offset: d.rows.length });
    setMore(false);
    if (r.ok) setD({ ...d, rows: [...d.rows, ...r.data.rows] }); else setError(r.message);
  }
  const dash = '…';
  return (
    <AppPage title="Available balance" back="/account">
      <Seg items={[{ key: 'guest', label: 'Guests' }, { key: 'listener', label: 'Listeners' }]} value={role} onChange={setRole} />
      {error && <Notice tone="danger">{error}</Notice>}
      <Hero label={role === 'guest' ? 'Guest wallets, now' : 'Listener wallets, now'} value={d ? taka(d.total) : dash}>
        <div className="grid grid-cols-2 gap-2">
          <MiniStat label="People with a balance" value={d ? String(d.people) : dash} />
          <MiniStat label="Same as" value="Money owed" />
        </div>
      </Hero>
      <label className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface px-3.5 py-2.5 text-sm font-semibold text-ink">
        Highest first
        <input type="checkbox" className="h-5 w-5" checked={highest} onChange={(e) => setHighest(e.target.checked)} />
      </label>
      <Group title={highest ? 'Highest balance first' : 'Latest wallet movement first'}>
        {d && d.rows.length === 0 && <p className="px-3.5 py-4 text-sm text-ink-soft">Nobody has a balance.</p>}
        {d?.rows.map((r) => (
          <Link key={r.user_id} href={`/users/${r.user_id}`} className="block border-t border-line px-3.5 py-3 first:border-t-0">
            <div className="flex items-center justify-between gap-3">
              <p className="min-w-0 truncate text-sm font-semibold text-ink">{r.name || r.user_id.slice(0, 8)}</p>
              <p className="text-sm font-bold tabular-nums text-ink">{taka(r.balance)}</p>
            </div>
            <p className="mt-0.5 text-xs text-ink-soft">Last movement {r.last_at ? dhakaTime(r.last_at) : '—'}</p>
            {role === 'listener' && !!r.pending_withdrawal && (
              <p className="mt-0.5 text-xs text-warn-ink">Withdrawal waiting: {taka(r.pending_withdrawal)} (already out of this balance)</p>
            )}
          </Link>
        ))}
      </Group>
      {d && d.rows.length < d.people && <Button variant="secondary" onClick={() => void loadMore()} disabled={more}>{more ? 'Loading…' : 'Show more'}</Button>}
    </AppPage>
  );
}
