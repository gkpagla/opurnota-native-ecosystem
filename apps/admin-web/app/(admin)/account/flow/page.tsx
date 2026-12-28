'use client';

import { RequirePermission } from '@/src/components/AdminShell';
import { AppPage, Group, Hero, PeriodTabs, Row } from '@/src/components/AccountParts';
import type { Flow } from '@/src/lib/account';
import { taka } from '@/src/lib/format';
import { Notice } from '@/src/ui/primitives';
import { usePeriodData, useWithdrawPaid } from '../_use';

export default function Page() {
  return <RequirePermission permission="finance.read"><FlowPage /></RequirePermission>;
}

function FlowPage() {
  const { period, setPeriod, custom, setCustom, range, data: f, error } = usePeriodData<Flow>('admin_account_flow');
  const wp = useWithdrawPaid(range);
  const v = (n: number | undefined) => (f && n !== undefined ? taka(n) : '…');
  const tone = (n: number | undefined) => (n && n < 0 ? 'danger' : undefined) as 'danger' | undefined;
  return (
    <AppPage title="Money in & out" back="/account">
      <PeriodTabs value={period} onChange={setPeriod} custom={custom} onCustom={setCustom} />
      {error && <Notice tone="danger">{error}</Notice>}
      <Hero label="Change in all wallets (in − out)" value={v(f?.wallet_change)}>
        <p className="text-xs opacity-80">Every line below adds up to this. Platform records are not wallet money and are in Profit &amp; Loss.</p>
      </Hero>
      <Group title="Money in">
        <Row title="Guest deposits" value={v(f?.deposits)} />
        <Row title="Refunds to Guests" value={v(f?.refunds)} />
        <Row title="Withdrawals returned to Listeners" value={v(f?.withdrawals_returned)} />
        <Row title="Referral bonus" value={v(f?.referral_bonus)} />
        <Row title="Rewards / gifts" value={v(f?.rewards)} />
        <Row title="Admin balance added" value={v(f?.admin_added)} />
      </Group>
      <Group title="Listener pay (money in to Listener wallets)">
        <Row title="Calls" value={v(f?.listener_pay_calls)} />
        <Row title="Friendly sessions" value={v(f?.listener_pay_sessions)} />
        <Row title="Bookings" value={v(f?.listener_pay_booking)} />
        <Row title="Other Listener pay" value={v(f?.listener_pay_other)} />
      </Group>
      <Group title="Money out">
        <Row title="Guest spending (calls, chat, sessions, gifts)" value={v(f?.guest_spending)} valueTone={tone(f?.guest_spending)} />
        <Row title="Withdrawals requested" sub="Wallet money left when it was requested" value={v(f?.withdrawals_requested)} valueTone={tone(f?.withdrawals_requested)} />
        <Row title="Booking penalties / dues" value={v(f?.booking_penalty_dues)} valueTone={tone(f?.booking_penalty_dues)} />
        <Row title="Admin balance removed" value={v(f?.admin_removed)} valueTone={tone(f?.admin_removed)} />
      </Group>
      <Group title="Information only (not added above)">
        <Row title="Paid withdrawals" sub={wp ? `${wp.paid_count} payments sent to Listeners in this period` : 'Sent to Listeners in this period'} value={wp ? taka(wp.paid_total) : '…'} valueTone="ok" href="/account/withdraw?tab=paid" />
      </Group>
      <Group title="Anything else">
        <Row title="Other" sub="Any ledger type not listed above" value={v(f?.other)} />
      </Group>
      <p className="px-1 text-xs text-ink-soft">Guest spending is the same money that becomes Listener pay and platform income, so Money in and Money out are not a profit figure.</p>
    </AppPage>
  );
}
