'use client';

import Link from 'next/link';
import { RequirePermission } from '@/src/components/AdminShell';
import { AppPage, Group, Hero, MiniStat, PeriodTabs, Row } from '@/src/components/AccountParts';
import type { WithdrawPaid } from '@/src/lib/account';
import { dhakaTime, taka } from '@/src/lib/format';
import { Notice } from '@/src/ui/primitives';
import { usePeriodData } from '../_use';

export default function Page() {
  return <RequirePermission permission="finance.read"><WithdrawPaidPage /></RequirePermission>;
}

function WithdrawPaidPage() {
  const { period, setPeriod, custom, setCustom, data: d, error } = usePeriodData<WithdrawPaid>('admin_account_withdraw_paid');
  const dash = '…';
  return (
    <AppPage title="Withdraw paid" back="/account">
      <PeriodTabs value={period} onChange={setPeriod} custom={custom} onCustom={setCustom} />
      {error && <Notice tone="danger">{error}</Notice>}
      <Hero label="Paid to Listeners in this period" value={d ? taka(d.paid_total) : dash}>
        <div className="grid grid-cols-2 gap-2">
          <MiniStat label="Payments" value={d ? String(d.paid_count) : dash} />
          <MiniStat label="Web / App" value={d ? `${taka(d.paid_web)} / ${taka(d.paid_app)}` : dash} />
        </div>
        <p className="mt-2 text-xs opacity-80">Information only. The money left the wallet when it was requested, so this is not added to expenses or taken from profit.</p>
      </Hero>
      <Group>
        <Row title="Still waiting to be paid" sub={d ? `${d.pending_count} requests` : undefined} value={d ? taka(d.pending_total) : dash} href="/app-payouts" />
      </Group>
      <Group title="Payments, newest first">
        {d && d.rows.length === 0 && <p className="px-3.5 py-4 text-sm text-ink-soft">No withdrawal was paid in this period.</p>}
        {d?.rows.map((r) => (
          <Link key={`${r.source}-${r.id}`} href={`/users/${r.user_id}`} className="block border-t border-line px-3.5 py-3 first:border-t-0">
            <div className="flex items-center justify-between gap-3">
              <p className="min-w-0 truncate text-sm font-semibold text-ink">{r.name || r.user_id.slice(0, 8)}</p>
              <p className="text-sm font-bold tabular-nums text-mint-ink">{taka(r.paisa)}</p>
            </div>
            <p className="mt-0.5 break-all text-xs text-ink-soft">{[r.method, r.account].filter(Boolean).join(' · ') || '—'}{r.ref ? ` · Ref ${r.ref}` : ''}</p>
            <p className="mt-0.5 text-xs text-ink-soft">Requested {dhakaTime(r.requested_at)} · Paid {dhakaTime(r.paid_at)} · {r.source === 'web' ? 'Web' : 'App'}</p>
          </Link>
        ))}
      </Group>
      {d && d.paid_count > d.rows.length && <p className="px-1 text-xs text-ink-soft">Showing the latest {d.rows.length} of {d.paid_count}.</p>}
    </AppPage>
  );
}
