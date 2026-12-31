'use client';

import { useCallback, useEffect, useState } from 'react';
import { RequirePermission } from '@/src/components/AdminShell';
import { AppPage, Group, Hero, PeriodTabs, Row } from '@/src/components/AccountParts';
import { rpc, type IncomeList } from '@/src/lib/account';
import { dhakaTime, taka } from '@/src/lib/format';
import { Button, Notice } from '@/src/ui/primitives';
import { usePeriodData } from '../_use';

const PAGE = 50;
export const INCOME_LABELS: Record<string, string> = {
  audio_call: 'Audio sessions', video_call: 'Video sessions', friendly: 'Friendly sessions', chat: 'Chat messages', video_chat: 'Video session chat',
  sms_gift: 'SMS gifts', story: 'Group story', booking: 'Booking sessions', advance_booking: 'Advance booking', penalty: 'No-show penalties',
  referral: 'Referral bonus (cost)', other: 'Other',
};
const ORDER = ['audio_call', 'video_call', 'friendly', 'chat', 'video_chat', 'sms_gift', 'story', 'booking', 'advance_booking', 'penalty', 'referral', 'other'];

export default function Page() {
  return <RequirePermission permission="finance.read"><Income /></RequirePermission>;
}

function Income() {
  const { period, setPeriod, custom, setCustom, range } = usePeriodData<unknown>('');
  const [source, setSource] = useState<string | null>(null);
  const [d, setD] = useState<IncomeList | null>(null);
  const [error, setError] = useState('');
  const [more, setMore] = useState(false);
  const valid = !!range.from && !!range.to && range.from <= range.to;
  const call = useCallback((offset: number) => rpc<IncomeList>('admin_account_income_list', { p_from: range.from, p_to: range.to, p_source: source, p_limit: PAGE, p_offset: offset }), [range.from, range.to, source]);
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
  const keys = ORDER.filter((k) => d && d.by_source[k] !== undefined);
  return (
    <AppPage title="Platform income" back="/account">
      <PeriodTabs value={period} onChange={(k) => { setPeriod(k); setD(null); }} custom={custom} onCustom={(c) => { setCustom(c); setD(null); }} />
      {error && <Notice tone="danger">{error}</Notice>}
      <Hero label="Platform income in this period" value={d ? taka(d.total) : '…'}>
        <p className="text-xs opacity-80">Same figure as the Main Account box. Tap a source to see only its entries. Income is before free minutes; those are in All expenses › Marketing purpose.</p>
      </Hero>
      <Group title="By source">
        <Row title="All sources" value={d ? taka(d.total) : '…'} onClick={() => { setSource(null); setD(null); }} trailing={source === null ? <span className="text-xs font-bold text-primary-ink">Showing</span> : undefined} />
        {keys.map((k) => (
          <Row key={k} title={INCOME_LABELS[k] ?? k} value={taka(d?.by_source[k] ?? 0)} valueTone={(d?.by_source[k] ?? 0) < 0 ? 'danger' : undefined}
            onClick={() => { setSource(k); setD(null); }} trailing={source === k ? <span className="text-xs font-bold text-primary-ink">Showing</span> : undefined} />
        ))}
      </Group>
      <Group title="Entries, newest first">
        {d && d.rows.length === 0 && <p className="px-3.5 py-4 text-sm text-ink-soft">No income entry in this period.</p>}
        {d?.rows.map((r) => (
          <div key={r.id} className="border-t border-line px-3.5 py-3 first:border-t-0">
            <div className="flex items-center justify-between gap-3">
              <p className="min-w-0 truncate text-sm font-semibold text-ink">{INCOME_LABELS[r.source] ?? r.source}</p>
              <p className={`text-sm font-bold tabular-nums ${r.paisa < 0 ? 'text-danger-ink' : 'text-mint-ink'}`}>{taka(r.paisa)}</p>
            </div>
            {(r.guest || r.listener) && <p className="mt-0.5 break-words text-xs text-ink-soft">{r.guest ? `Guest ${r.guest}` : ''}{r.guest && r.listener ? ' → ' : ''}{r.listener ? `Listener ${r.listener}` : ''}</p>}
            <p className="mt-0.5 text-xs text-ink-soft">{dhakaTime(r.at)}</p>
          </div>
        ))}
      </Group>
      {d && d.rows.length < d.count && <Button variant="secondary" onClick={() => void loadMore()} disabled={more}>{more ? 'Loading…' : 'Show more'}</Button>}
    </AppPage>
  );
}
