'use client';

import { RequirePermission } from '@/src/components/AdminShell';
import { AppPage, Group, PeriodTabs, Row } from '@/src/components/AccountParts';
import { taka } from '@/src/lib/format';
import { Notice } from '@/src/ui/primitives';
import { useOverview } from '../_use';

export default function Page() {
  return <RequirePermission permission="finance.read"><Profit /></RequirePermission>;
}

function Profit() {
  const { period, setPeriod, data: d, error } = useOverview();
  const v = (n: number | undefined) => (d && n !== undefined ? taka(n) : '…');
  const i = d?.income; const e = d?.expenses;
  return (
    <AppPage title="Profit & Loss" back="/account">
      <PeriodTabs value={period} onChange={setPeriod} />
      {error && <Notice tone="danger">{error}</Notice>}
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
        <Row title="Free credit given to Guests" value={v(e?.free_credit)} />
        <Row title="Monthly expenses paid" value={v(e?.monthly_paid)} href="/account/monthly" />
        <Row title="Daily expenses" value={v(e?.daily)} href="/account/daily" />
        <Row title="Total expenses" value={v(e?.total)} />
      </Group>
      <Group><Row title="Net profit" value={v(d?.net_profit)} valueTone={d && d.net_profit < 0 ? 'danger' : 'ok'} /></Group>
      <p className="px-1 text-xs text-ink-soft">Wallet balances and Listener dues are money owed, never profit. Do not add per-minute costs again as a monthly expense; they are already in Direct cost.</p>
    </AppPage>
  );
}
