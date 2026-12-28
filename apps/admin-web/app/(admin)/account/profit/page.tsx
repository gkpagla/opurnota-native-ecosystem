'use client';

import { RequirePermission } from '@/src/components/AdminShell';
import { AppPage, Group, PeriodTabs, Row } from '@/src/components/AccountParts';
import { taka } from '@/src/lib/format';
import { rpc, type TrendRow } from '@/src/lib/account';
import { Notice } from '@/src/ui/primitives';
import { useEffect, useState } from 'react';
import { useOverview } from '../_use';

export default function Page() {
  return <RequirePermission permission="finance.read"><Profit /></RequirePermission>;
}

function Profit() {
  const { period, setPeriod, custom, setCustom, data: d, error } = useOverview();
  const [trend, setTrend] = useState<TrendRow[] | null>(null);
  useEffect(() => { void rpc<TrendRow[]>('admin_account_trend').then((r) => r.ok && setTrend(r.data)); }, []);
  const top = Math.max(1, ...(trend ?? []).flatMap((t) => [t.income, t.expenses]));
  const v = (n: number | undefined) => (d && n !== undefined ? taka(n) : '…');
  const i = d?.income; const e = d?.expenses;
  return (
    <AppPage title="Profit & Loss" back="/account">
      <PeriodTabs value={period} onChange={setPeriod} custom={custom} onCustom={setCustom} />
      {error && <Notice tone="danger">{error}</Notice>}
      <Group title="Income vs expenses, last 6 months">
        <div className="px-3.5 py-3">
          <div className="flex h-24 items-end gap-2">
            {(trend ?? []).map((t) => (
              <div key={t.month} className="flex h-full flex-1 items-end gap-0.5" title={`${t.month.slice(0, 7)} income ${taka(t.income)}, expenses ${taka(t.expenses)}`}>
                <i className="flex-1 rounded-t bg-primary" style={{ height: `${Math.max(2, (t.income / top) * 100)}%` }} />
                <i className="flex-1 rounded-t bg-[#10B981]" style={{ height: `${Math.max(2, (t.expenses / top) * 100)}%` }} />
              </div>
            ))}
          </div>
          <div className="mt-1 flex gap-2 text-[10px] text-ink-soft">{(trend ?? []).map((t) => <span key={t.month} className="flex-1 text-center">{t.month.slice(5, 7)}</span>)}</div>
          <p className="mt-2 text-[11px] text-ink-soft"><span className="text-primary-ink">■</span> Platform income &nbsp; <span className="text-[#10B981]">■</span> Monthly + daily expenses</p>
        </div>
      </Group>
      <Group title="Platform income">
        <Row title="Calls (audio, video, Friendly)" value={v(i?.calls)} />
        <Row title="Booking sessions" value={v(i?.booking)} />
        <Row title="Advance bookings" value={v(i?.advance_booking)} />
        <Row title="Paid chat messages" value={v(i?.chat)} />
        <Row title="Video-call chat messages" value={v(i?.video_chat)} />
        <Row title="SMS gifts" value={v(i?.sms_gift)} />
        <Row title="Group story" value={v(i?.story)} />
        <Row title="No-show penalties" value={v(i?.penalty)} />
        <Row title="Referral bonus paid (−)" sub="Taken from platform income" value={v(i?.referral)} />
        <Row title="Other" value={v(i?.other)} />
        <Row title="Total income" value={v(i?.total)} valueTone="ok" />
      </Group>
      <Group title="Expenses">
        <Row title="Direct cost (per paid minute)" value={v(e?.direct_cost)} />
        <Row title="Rewards" value={v(e?.rewards)} />
        <Row title="Monthly gift to Listeners" value={v(e?.gifts)} />
        <Row title="Monthly expenses paid" value={v(e?.monthly_paid)} href="/account/monthly" />
        <Row title="Daily expenses" value={v(e?.daily)} href="/account/daily" />
        <Row title="Total expenses" value={v(e?.total)} />
      </Group>
      <Group title="Admin balance added / removed (not counted in profit)">
        <Row title="Added to wallets" sub="Manual credits, bonuses, bKash top-ups" value={v(d?.admin_balance.added)} />
        <Row title="Removed from wallets" sub="Corrections, wallet resets, refunds" value={v(d?.admin_balance.removed)} />
      </Group>
      <Group><Row title="Net profit" value={v(d?.net_profit)} valueTone={d && d.net_profit < 0 ? 'danger' : 'ok'} /></Group>
      <p className="px-1 text-xs text-ink-soft">Wallet balances and Listener dues are money owed, never profit. Do not add per-minute costs again as a monthly expense; they are already in Direct cost.</p>
    </AppPage>
  );
}
