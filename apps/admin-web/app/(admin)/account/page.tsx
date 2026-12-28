'use client';

import { RequirePermission } from '@/src/components/AdminShell';
import { AppPage, Group, Hero, MiniStat, PeriodTabs, Row } from '@/src/components/AccountParts';
import { taka } from '@/src/lib/format';
import { Notice } from '@/src/ui/primitives';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { periodQuery, useOverview, useWithdrawPaid } from './_use';

export default function Page() {
  return <RequirePermission permission="finance.read"><Overview /></RequirePermission>;
}

function Overview() {
  const { period, setPeriod, custom, setCustom, range, data: d, error } = useOverview();
  const wp = useWithdrawPaid(range);
  const pq = periodQuery(period, custom);
  const dash = '…';
  return (
    <AppPage title="Main Account">
      <PeriodTabs value={period} onChange={setPeriod} custom={custom} onCustom={setCustom} />
      {error && <Notice tone="danger">{error}</Notice>}
      <Hero label="Net profit (platform income − expenses)" value={d ? taka(d.net_profit) : dash}>
        <div className="grid grid-cols-2 gap-2">
          <Link href={`/account/income?${pq}`} aria-label="Platform income details" className="relative block"><MiniStat label="Platform income" value={d ? taka(d.income.total) : dash} /><ChevronRight size={16} className="absolute right-2 top-2 opacity-80" aria-hidden /></Link>
          <Link href={`/account/expenses?${pq}`} aria-label="All expenses details" className="relative block"><MiniStat label="All expenses" value={d ? taka(d.expenses.total) : dash} /><ChevronRight size={16} className="absolute right-2 top-2 opacity-80" aria-hidden /></Link>
        </div>
      </Hero>
      <Group title="Money owed to others (not profit)">
        <Row title="Listener payable" sub="Listener wallets, who has how much" value={d ? taka(d.owed.listener_wallets) : dash} href="/account/balances?tab=listener" />
        <Row title="Pending withdrawals" sub={d ? `${d.owed.pending_withdrawals.web_count + d.owed.pending_withdrawals.app_count} requests` : undefined}
          value={d ? taka(d.owed.pending_withdrawals.web_paisa + d.owed.pending_withdrawals.app_paisa) : dash} href="/account/withdraw?tab=pending" />
        <Row title="Guest wallets held" sub="Prepaid balance, who has how much" value={d ? taka(d.owed.guest_wallets) : dash} href="/account/balances?tab=guest" />
      </Group>
      <Group title="Paid to Listeners (information)">
        <Row title="Paid withdrawals" sub={wp ? `${wp.paid_count} payments · not part of profit` : 'Money already sent'} value={wp ? taka(wp.paid_total) : dash} href="/account/withdraw?tab=paid" valueTone="ok" />
      </Group>
      <Group title="Account">
        <Row title="Profit & Loss" sub="Income − expenses, 6-month chart" href="/account/profit" />
        <Row title="Platform income" sub="By source, every entry" href={`/account/income?${pq}`} />
        <Row title="All expenses" sub="By type, every entry" href={`/account/expenses?${pq}`} />
        <Row title="Admin balance" sub="bKash or Test purpose" href="/account/balance" />
        <Row title="Money in & out" sub="Every wallet movement" href="/account/flow" />
        <Row title="Withdrawals" sub="Pending and paid, who and when" href="/account/withdraw" />
        <Row title="Available balance" sub="Guests and Listeners, now" href="/account/balances" />
        <Row title="Monthly expenses" sub="Fixed, every month" href="/account/monthly" />
        <Row title="Daily expenses" sub="Extra, when they happen" href="/account/daily" />
        <Row title="Money owed" sub="Wallets, withdrawals, dues" href="/account/owed" />
        <Row title="Reports & CSV" sub="Daily / monthly report, Listener settlement" href="/reports" />
      </Group>
    </AppPage>
  );
}
