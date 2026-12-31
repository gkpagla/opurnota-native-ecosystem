'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { RequirePermission } from '@/src/components/AdminShell';
import { AppPage, Group, Hero, PeriodTabs, Row } from '@/src/components/AccountParts';
import { rpc, type ExpenseList } from '@/src/lib/account';
import { dhakaTime, taka } from '@/src/lib/format';
import { Button, Notice } from '@/src/ui/primitives';
import { usePeriodData } from '../_use';

const PAGE = 50;
const LABEL: Record<string, string> = { monthly: 'Monthly expenses', daily: 'Daily expenses', test: 'Test purpose', bonus: 'Bonus', marketing: 'Marketing purpose' };
const SUB: Record<string, string> = { marketing: 'Free minutes' };
const TOTALS_ONLY: Record<string, string> = { direct_cost: 'Direct cost', rewards: 'Rewards', gifts: 'Gifts' };

export default function Page() {
  return <RequirePermission permission="finance.read"><Expenses /></RequirePermission>;
}

function Expenses() {
  const { period, setPeriod, custom, setCustom, range } = usePeriodData<unknown>('');
  const [type, setType] = useState<string | null>(null);
  const [d, setD] = useState<ExpenseList | null>(null);
  const [error, setError] = useState('');
  const [more, setMore] = useState(false);
  const valid = !!range.from && !!range.to && range.from <= range.to;
  const call = useCallback((offset: number) => rpc<ExpenseList>('admin_account_expense_list', { p_from: range.from, p_to: range.to, p_type: type, p_limit: PAGE, p_offset: offset }), [range.from, range.to, type]);
  useEffect(() => {
    if (!valid) return;
    let on = true; setError('');
    void call(0).then((r) => { if (!on) return; if (r.ok) setD(r.data); else setError(r.message); });
    return () => { on = false; };
  }, [call, valid]);
  async function loadMore() {
    if (!d) return;
    setMore(true); const r = await call(d.rows.length); setMore(false);
    if (r.ok) setD({ ...d, rows: [...d.rows, ...r.data.rows] }); else setError(r.message);
  }
  const showing = <span className="text-xs font-bold text-primary-ink">Showing</span>;
  return (
    <AppPage title="All expenses" back="/account">
      <PeriodTabs value={period} onChange={(k) => { setPeriod(k); setD(null); }} custom={custom} onCustom={(c) => { setCustom(c); setD(null); }} />
      {error && <Notice tone="danger">{error}</Notice>}
      <Hero tone="amber" label="All expenses in this period" value={d ? taka(d.total) : '…'}>
        <p className="text-xs opacity-80">Same figure as the Main Account box. Tap a type to see only its entries. Marketing purpose is what the platform paid Listeners for free minutes.</p>
      </Hero>
      <Group title="By type">
        <Row title="All types" value={d ? taka(d.total) : '…'} onClick={() => { setType(null); setD(null); }} trailing={type === null ? showing : undefined} />
        {Object.keys(LABEL).map((k) => (
          <Row key={k} title={LABEL[k] ?? k} sub={SUB[k]} value={d ? taka(d.by_type[k] ?? 0) : '…'} onClick={() => { setType(k); setD(null); }} trailing={type === k ? showing : undefined} />
        ))}
        {d && Object.keys(TOTALS_ONLY).filter((k) => (d.by_type[k] ?? 0) !== 0).map((k) => (
          <Row key={k} title={TOTALS_ONLY[k] ?? k} sub="Total only, no separate entries" value={taka(d.by_type[k] ?? 0)} />
        ))}
      </Group>
      <Group title="Entries, newest first">
        {d && d.rows.length === 0 && <p className="px-3.5 py-4 text-sm text-ink-soft">No expense entry in this period.</p>}
        {d?.rows.map((r) => {
          const inner = (
            <>
              <div className="flex items-center justify-between gap-3">
                <p className="min-w-0 truncate text-sm font-semibold text-ink">{r.name}</p>
                <p className={`text-sm font-bold tabular-nums ${r.paisa < 0 ? 'text-mint-ink' : 'text-ink'}`}>{taka(r.paisa)}</p>
              </div>
              {r.type === 'marketing' ? (
                <p className="mt-0.5 break-words text-xs text-ink-soft">{r.guest ? `Guest ${r.guest}` : 'Guest'} → {r.listener ? `Listener ${r.listener}` : 'Listener'} · {r.media === 'video' ? 'Video' : 'Audio'} · {r.seconds ?? 0} sec · {r.note}</p>
              ) : (
                <p className="mt-0.5 break-words text-xs text-ink-soft">{LABEL[r.type] ?? r.type}{r.who ? ` · ${r.who}` : ''}{r.note ? ` · ${r.note}` : ''}</p>
              )}
              <p className="mt-0.5 text-xs text-ink-soft">{r.type === 'monthly' || r.type === 'daily' ? r.day : dhakaTime(r.at)}</p>
            </>
          );
          const cls = 'block border-t border-line px-3.5 py-3 first:border-t-0';
          return r.type === 'monthly' ? <Link key={r.id} href="/account/monthly" className={cls}>{inner}</Link>
            : r.type === 'daily' ? <Link key={r.id} href="/account/daily" className={cls}>{inner}</Link>
            : <div key={r.id} className={cls}>{inner}</div>;
        })}
      </Group>
      {d && d.rows.length < d.count && <Button variant="secondary" onClick={() => void loadMore()} disabled={more}>{more ? 'Loading…' : 'Show more'}</Button>}
    </AppPage>
  );
}
