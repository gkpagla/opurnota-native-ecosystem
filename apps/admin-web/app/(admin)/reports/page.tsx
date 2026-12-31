'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { RequirePermission } from '@/src/components/AdminShell';
import { useAdminSession } from '@/src/lib/admin-session';
import {
  addDays,
  csvTaka,
  dayCount,
  dhakaToday,
  downloadCsv,
  loadReport,
  loadSettlement,
  loadSummary,
  logExport,
  monthStart,
  toCsv,
  type Bucket,
  type CsvColumn,
  type ExportReport,
  type FinanceSummary,
  type ReportRow,
  type SettlementRow,
} from '@/src/lib/finance';
import { rpc } from '@/src/lib/account';
import { taka } from '@/src/lib/format';
import { Badge, Button, Card, cx, EmptyState, Field, Input, Notice, PageHeader, Stat } from '@/src/ui/primitives';

export default function ReportsPage() {
  return (
    <RequirePermission permission="finance.read">
      <Reports />
    </RequirePermission>
  );
}

type Range = { from: string; to: string };

function presets(today: string): { label: string; range: Range }[] {
  const lastMonthEnd = addDays(monthStart(today), -1);
  return [
    { label: "Today", range: { from: today, to: today } },
    { label: "This month", range: { from: monthStart(today), to: today } },
    { label: "Last month", range: { from: monthStart(lastMonthEnd), to: lastMonthEnd } },
    { label: "Last 30 days", range: { from: addDays(today, -29), to: today } },
  ];
}

const REPORT_COLUMNS: { key: keyof ReportRow; label: string; hint: string }[] = [
  { key: 'guest_spend_paisa', label: "Guest cost", hint: "Session fee (instant + booking)" },
  { key: 'guest_refund_paisa', label: "Guest refund", hint: "Refund to Guest" },
  { key: 'listener_earning_paisa', label: "Listener earnings", hint: "Connected time earnings" },
  { key: 'platform_paisa', label: "Platform share", hint: "Platform record in the live ledger (including penalties)" },
  { key: 'penalty_paisa', label: "No-show penalty", hint: "Booking 10% penalty" },
  { key: 'due_created_paisa', label: "New dues", hint: "Due created because of no balance" },
  { key: 'due_recovered_paisa', label: "Dues recovery", hint: "Deducted from future earnings" },
  { key: 'listener_gift_paisa', label: "Monthly gift", hint: "Live monthly gift" },
  { key: 'reward_cost_paisa', label: "Reward/referral cost", hint: "V3 rewards, excluding reversal" },
  { key: 'reward_released_paisa', label: "Reward in wallet", hint: "Transfer reward to wallet" },
  { key: 'admin_credit_paisa', label: "Admin deposit", hint: "Guest wallet deposit (with reason)" },
  { key: 'topup_paisa', label: "Add money", hint: "Approved Guest deposits" },
  { key: 'payout_requested_paisa', label: "Withdrawal request", hint: "Listener withdrawal requests" },
  { key: 'payout_paid_paisa', label: "Withdrawal paid", hint: "Mark as paid (bKash/Nagad/Rocket)" },
  { key: 'payout_returned_paisa', label: "Withdrawal refund", hint: "Cancel and refund to wallet" },
  { key: 'direct_expense_paisa', label: "Direct cost", hint: "Paid minutes × admin-set cost per minute" },
];

function Reports() {
  const { can } = useAdminSession();
  const canExport = can('finance.export');
  const today = useMemo(() => dhakaToday(), []);
  const [range, setRange] = useState<Range>({ from: monthStart(today), to: today });
  const [draft, setDraft] = useState<Range>(range);
  const [bucket, setBucket] = useState<Bucket>('day');
  const [rows, setRows] = useState<ReportRow[] | null>(null);
  const [summary, setSummary] = useState<FinanceSummary | null>(null);
  const [mkt, setMkt] = useState<{ cost: number; calls: number } | null>(null);
  const [settlement, setSettlement] = useState<SettlementRow[] | null>(null);
  const [problem, setProblem] = useState<'missing' | 'error' | null>(null);
  const [message, setMessage] = useState<{ tone: 'ok' | 'warn' | 'danger'; text: string } | null>(null);

  const days = dayCount(draft.from, draft.to);
  const draftError =
    !draft.from || !draft.to || draft.from > draft.to
      ? 'Start date must be before the end date.'
      : draft.to > today
        ? 'Future dates are not allowed.'
        : bucket === 'day' && days > 366
          ? "Daily reports max 366 days. Choose monthly."
          : days > 1100
            ? "Max 3 years."
            : '';

  const load = useCallback(async () => {
    setRows(null);
    setSummary(null);
    setMkt(null);
    void rpc<{ cost: number; calls: number }>('admin_account_marketing_total', { p_from: range.from, p_to: range.to }).then((m) => { if (m.ok) setMkt(m.data); });
    setSettlement(null);
    setProblem(null);
    const [report, total, settle] = await Promise.all([
      loadReport(range.from, range.to, bucket),
      loadSummary(range.from, range.to),
      loadSettlement(range.from, range.to),
    ]);
    const states = [report.state, total.state, settle.state];
    if (states.includes('missing')) setProblem('missing');
    else if (states.includes('error')) setProblem('error');
    setRows(report.state === 'ok' ? [...report.data].reverse() : []);
    setSummary(total.state === 'ok' ? total.data : null);
    setSettlement(settle.state === 'ok' ? settle.data : []);
  }, [range, bucket]);

  useEffect(() => {
    void load();
  }, [load]);

  function apply(next: Range) {
    setDraft(next);
    setRange(next);
    setMessage(null);
  }

  async function exportCsv<T>(report: ExportReport, list: T[], columns: CsvColumn<T>[]) {
    const logged = await logExport(report, range.from, range.to, list.length);
    if (logged.state !== 'ok') {
      setMessage({ tone: 'danger', text: "Could not write the export to the audit log, so the CSV was not provided." });
      return;
    }
    downloadCsv(`opurnota-${report}-${range.from}-to-${range.to}.csv`, toCsv(list, columns));
    setMessage({ tone: 'ok', text: "CSV downloaded and written to the audit log." });
  }

  const reportCsvColumns: CsvColumn<ReportRow>[] = [
    { header: bucket === 'day' ? 'Date (Dhaka)' : 'Month', value: (r) => (bucket === 'day' ? r.period : r.period.slice(0, 7)) },
    ...REPORT_COLUMNS.map((c) => ({ header: `${c.label} (taka)`, value: (r: ReportRow) => csvTaka(r[c.key] as number) })),
    { header: 'Paid minutes', value: (r) => r.paid_minutes },
  ];

  const settlementCsvColumns: CsvColumn<SettlementRow>[] = [
    { header: 'Listener', value: (r) => r.nickname },
    { header: 'Listener ID', value: (r) => r.listener_id },
    { header: 'Aay (taka)', value: (r) => csvTaka(r.earning_paisa) },
    { header: 'Masik upohar (taka)', value: (r) => csvTaka(r.gift_paisa) },
    { header: 'Reward wallet-e (taka)', value: (r) => csvTaka(r.reward_released_paisa) },
    { header: 'Booking penalty/due adai (taka)', value: (r) => csvTaka(r.booking_adjustment_paisa) },
    { header: 'Payout request (taka)', value: (r) => csvTaka(r.payout_requested_paisa) },
    { header: 'Payout paid (taka)', value: (r) => csvTaka(r.payout_paid_paisa) },
    { header: 'Ekhon pending payout (taka)', value: (r) => csvTaka(r.payout_pending_paisa) },
    { header: 'Ekhon wallet (taka)', value: (r) => csvTaka(r.balance_paisa) },
    { header: 'Ekhon due (taka)', value: (r) => csvTaka(r.due_open_paisa) },
    { header: 'KYC', value: (r) => (r.kyc_verified ? 'verified' : 'no') },
  ];

  const t = summary?.totals;
  const profit = summary?.profit;
  const open = summary?.open;
  const usedPct = profit && profit.reward_limit_paisa > 0 ? Math.round((profit.reward_cost_paisa / profit.reward_limit_paisa) * 100) : null;

  return (
    <>
      <div className="mb-5 rounded-2xl border border-line bg-gradient-to-br from-primary/10 via-surface to-surface p-4 sm:p-6">
        <PageHeader
        title="Reports & CSV"
        description="View only. Figures come from the live money ledger. Live rules and balances are not changed. Dates and times are in Dhaka time, amounts in taka."
      />
      </div>
      <div className="grid min-w-0 gap-4 [&>*]:min-w-0">
        {problem === 'missing' && (
          <Notice tone="warn" title="The report function is not available yet">
            The sandbox migration 20261216000000_finance_reports.sql has not been applied. Reports will show once applied.
          </Notice>
        )}
        {problem === 'error' && <Notice tone="danger">Could not load the report. Check the dates and try again.</Notice>}
        {message && <Notice tone={message.tone}>{message.text}</Notice>}

        <Card>
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex flex-wrap gap-2">
              {presets(today).map((p) => (
                <Button
                  key={p.label}
                  variant={p.range.from === range.from && p.range.to === range.to ? 'primary' : 'secondary'}
                  onClick={() => apply(p.range)}
                >
                  {p.label}
                </Button>
              ))}
            </div>
            <Field label="from">
              <Input type="date" value={draft.from} max={today} onChange={(e) => setDraft({ ...draft, from: e.target.value })} />
            </Field>
            <Field label="until">
              <Input type="date" value={draft.to} max={today} onChange={(e) => setDraft({ ...draft, to: e.target.value })} />
            </Field>
            <Button variant="secondary" disabled={!!draftError} onClick={() => apply(draft)}>
              Show
            </Button>
            <div className="inline-flex rounded-xl border border-line bg-surface p-1">
              {(['day', 'month'] as const).map((b) => (
                <button
                  key={b}
                  type="button"
                  aria-pressed={bucket === b}
                  onClick={() => setBucket(b)}
                  className={cx('rounded-lg px-4 py-2 text-sm font-semibold', bucket === b ? 'bg-primary text-on-primary' : 'text-ink-soft hover:text-ink')}
                >
                  {b === 'day' ? 'Daily' : 'Monthly'}
                </button>
              ))}
            </div>
          </div>
          {draftError && <p className="mt-2 text-sm text-danger-ink">{draftError}</p>}
        </Card>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Guest cost" value={t ? taka(t.spend) : '…'} hint={t ? `Refund ${taka(t.refund)}` : undefined} />
          <Stat label="Listener earnings" value={t ? taka(t.earning) : '…'} hint={t ? `${t.minutes} Paid minutes` : undefined} />
          <Stat label="Platform share" value={t ? taka(t.platform) : '…'} hint={t ? `Penalty ${taka(t.penalty)} with` : undefined} />
          <Stat
            label="Net platform result"
            value={profit ? taka(profit.net_result_paisa) : '…'}
            hint="Platform share − gifts − admin deposits − rewards − direct cost"
          />
        </div>
        {mkt && mkt.cost > 0 && (
          <p className="text-xs text-ink-soft">Platform share here is after free minutes: {taka(mkt.cost)} ({mkt.calls} calls) went to Listeners for free minutes. In Main Account this is shown as Marketing purpose.</p>
        )}

        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-ink">Marketing profit protection ({profit ? profit.share_bps / 100 : 20}% limit)</h2>
              {profit && <Badge tone={profit.within_limit ? 'ok' : 'danger'}>{profit.within_limit ? "Within limit" : "Exceeded limit"}</Badge>}
            </div>
            {profit && t ? (
              <dl className="grid gap-2 text-sm">
                <Row label="Guest cost" value={taka(t.spend)} />
                <Row label="− Listener earnings" value={taka(t.earning)} />
                <Row label={`− direct cost (${taka(profit.expense_per_minute_paisa)}/minute)`} value={taka(t.expense)} />
                <Row label="− Guest refunds" value={taka(t.refund)} />
                <Row label="= contribution" value={taka(profit.contribution_paisa)} strong />
                <Row label={`Reward limit (${profit.share_bps / 100}%)`} value={taka(profit.reward_limit_paisa)} />
                <Row
                  label="Reward/referral cost"
                  value={`${taka(profit.reward_cost_paisa)}${usedPct !== null ? ` (${usedPct}%)` : ''}`}
                  strong
                />
              </dl>
            ) : (
              <p className="text-sm text-ink-soft">Loading…</p>
            )}
            {summary && !summary.sources.rewards && (
              <p className="mt-3 text-xs text-ink-soft">The V3 rewards table does not exist yet, so reward cost is 0. The per-minute cost is set by the admin on the Rewards page.</p>
            )}
          </Card>

          <Card>
            <h2 className="mb-3 text-base font-bold text-ink">Remaining now (as of today)</h2>
            {open ? (
              <dl className="grid gap-2 text-sm">
                <Row label={`Pending withdrawals (${open.payout_pending_count} ti)`} value={taka(open.payout_pending_paisa)} strong />
                <Row label="Listener wallet total" value={taka(open.listener_wallets_paisa)} />
                <Row label="Guest wallet total" value={taka(open.guest_wallets_paisa)} />
                <Row label="Listener dues (remaining penalty)" value={taka(open.due_open_paisa)} />
                <Row label="Reward pending" value={taka(open.reward_held_paisa)} />
              </dl>
            ) : (
              <p className="text-sm text-ink-soft">Loading…</p>
            )}
            {summary && !summary.sources.booking && (
              <p className="mt-3 text-xs text-ink-soft">The booking backend is not available yet, so penalty/due is 0.</p>
            )}
            <p className="mt-3 text-sm">
              <Link href="/app-payouts" className="font-semibold text-primary-ink underline">Go to the Withdrawals page</Link> to mark paid/reject (with reason, goes to the audit log).
            </p>
          </Card>
        </div>

        <Card className="p-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-4">
            <h2 className="text-base font-bold text-ink">{bucket === 'day' ? "Daily report" : "Monthly report"}</h2>
            {canExport && (
              <Button
                variant="secondary"
                disabled={!rows?.length}
                onClick={() => rows && void exportCsv(bucket === 'day' ? 'daily' : 'monthly', rows, reportCsvColumns)}
              >
                <Download size={16} aria-hidden /> CSV
              </Button>
            )}
          </div>
          {rows === null ? (
            <p className="px-5 py-6 text-sm text-ink-soft">Loading…</p>
          ) : rows.length === 0 ? (
            <div className="p-5"><EmptyState>No figures for this period.</EmptyState></div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[72rem] text-right text-sm tabular-nums">
                <thead className="bg-surface-2 text-xs text-ink-soft">
                  <tr>
                    <th className="sticky left-0 bg-surface-2 px-3 py-2 text-left">{bucket === 'day' ? "Date" : "months"}</th>
                    {REPORT_COLUMNS.map((c) => (
                      <th key={c.key} title={c.hint} className="px-3 py-2 font-semibold">{c.label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.period} className="whitespace-nowrap border-t border-line">
                      <td className="sticky left-0 whitespace-nowrap bg-surface px-3 py-2 text-left font-semibold">{bucket === 'day' ? r.period : r.period.slice(0, 7)}</td>
                      {REPORT_COLUMNS.map((c) => (
                        <td key={c.key} className={cx('px-3 py-2', (r[c.key] as number) === 0 && 'text-ink-soft/60')}>
                          {taka(r[c.key] as number)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card className="p-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-4">
            <div>
              <h2 className="text-base font-bold text-ink">Listener settlement</h2>
              <p className="text-xs text-ink-soft">Earnings and withdrawals for this period, plus current wallets, pending withdrawals, dues and identity verification.</p>
            </div>
            {canExport && (
              <Button
                variant="secondary"
                disabled={!settlement?.length}
                onClick={() => settlement && void exportCsv('settlement', settlement, settlementCsvColumns)}
              >
                <Download size={16} aria-hidden /> CSV
              </Button>
            )}
          </div>
          {settlement === null ? (
            <p className="px-5 py-6 text-sm text-ink-soft">Loading…</p>
          ) : settlement.length === 0 ? (
            <div className="p-5"><EmptyState>No Listener figures.</EmptyState></div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[60rem] text-right text-sm tabular-nums">
                <thead className="bg-surface-2 text-xs text-ink-soft">
                  <tr>
                    <th className="px-3 py-2 text-left">Listener</th>
                    <th className="px-3 py-2">Earnings</th>
                    <th className="px-3 py-2">Gifts + rewards</th>
                    <th className="px-3 py-2" title="Booking penalties, dues recovery, reversal">Booking adj.</th>
                    <th className="px-3 py-2">Withdrawal paid</th>
                    <th className="px-3 py-2">Pending withdrawals</th>
                    <th className="px-3 py-2">Wallet</th>
                    <th className="px-3 py-2">Dues</th>
                    <th className="px-3 py-2 text-left">Identity verification</th>
                  </tr>
                </thead>
                <tbody>
                  {settlement.map((r) => (
                    <tr key={r.listener_id} className="border-t border-line">
                      <td className="px-3 py-2 text-left">
                        <Link href={`/users/${r.listener_id}`} className="font-semibold text-ink hover:underline">{r.nickname}</Link>
                      </td>
                      <td className="px-3 py-2">{taka(r.earning_paisa)}</td>
                      <td className="px-3 py-2">{taka(r.gift_paisa + r.reward_released_paisa)}</td>
                      <td className="px-3 py-2">{taka(r.booking_adjustment_paisa)}</td>
                      <td className="px-3 py-2">{taka(r.payout_paid_paisa)}</td>
                      <td className={cx('px-3 py-2', r.payout_pending_paisa > 0 && 'font-semibold text-warn-ink')}>{taka(r.payout_pending_paisa)}</td>
                      <td className="px-3 py-2">{taka(r.balance_paisa)}</td>
                      <td className={cx('px-3 py-2', r.due_open_paisa > 0 && 'font-semibold text-danger-ink')}>{taka(r.due_open_paisa)}</td>
                      <td className="px-3 py-2 text-left">
                        <Badge tone={r.kyc_verified ? 'ok' : r.payout_pending_paisa > 0 ? 'danger' : 'neutral'}>
                          {r.kyc_verified ? "Verified" : "None"}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        {!canExport && <Notice>CSV export permission (finance.export) is for the Owner and Finance roles only.</Notice>}
      </div>
    </>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={cx('flex items-center justify-between gap-3', strong && 'border-t border-line pt-2 font-bold text-ink')}>
      <dt className={strong ? undefined : 'text-ink-soft'}>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}
