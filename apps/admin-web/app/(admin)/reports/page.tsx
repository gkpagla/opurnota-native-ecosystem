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
    { label: 'Aaj', range: { from: today, to: today } },
    { label: 'Ei mash', range: { from: monthStart(today), to: today } },
    { label: 'Gato mash', range: { from: monthStart(lastMonthEnd), to: lastMonthEnd } },
    { label: 'Shesh 30 din', range: { from: addDays(today, -29), to: today } },
  ];
}

const REPORT_COLUMNS: { key: keyof ReportRow; label: string; hint: string }[] = [
  { key: 'guest_spend_paisa', label: 'Guest khoroch', hint: 'Session charge (instant + booking)' },
  { key: 'guest_refund_paisa', label: 'Guest refund', hint: 'Guest-ke ferot' },
  { key: 'listener_earning_paisa', label: 'Listener aay', hint: 'Connected time-er earning' },
  { key: 'platform_paisa', label: 'Platform share', hint: 'Live ledger-er platform row (penalty soho)' },
  { key: 'penalty_paisa', label: 'No-show penalty', hint: 'Booking 10% penalty' },
  { key: 'due_created_paisa', label: 'Notun due', hint: 'Balance na thakay due hoyeche' },
  { key: 'due_recovered_paisa', label: 'Due adai', hint: 'Future earning theke kata' },
  { key: 'listener_gift_paisa', label: 'Masik upohar', hint: 'Live monthly gift' },
  { key: 'reward_cost_paisa', label: 'Reward/referral khoroch', hint: 'V3 reward, reverse bad' },
  { key: 'reward_released_paisa', label: 'Reward wallet-e', hint: 'Reward wallet-e transfer' },
  { key: 'admin_credit_paisa', label: 'Admin credit', hint: 'Guest wallet credit (karon soho)' },
  { key: 'topup_paisa', label: 'Top-up', hint: 'Approved Guest deposit' },
  { key: 'payout_requested_paisa', label: 'Payout request', hint: 'Listener withdrawal request' },
  { key: 'payout_paid_paisa', label: 'Payout paid', hint: 'Paid mark kora (bKash/Nagad/Rocket)' },
  { key: 'payout_returned_paisa', label: 'Payout ferot', hint: 'Reject kore wallet-e ferot' },
  { key: 'direct_expense_paisa', label: 'Direct khoroch', hint: 'Paid minute × admin-set per-minute khoroch' },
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
  const [settlement, setSettlement] = useState<SettlementRow[] | null>(null);
  const [problem, setProblem] = useState<'missing' | 'error' | null>(null);
  const [message, setMessage] = useState<{ tone: 'ok' | 'warn' | 'danger'; text: string } | null>(null);

  const days = dayCount(draft.from, draft.to);
  const draftError =
    !draft.from || !draft.to || draft.from > draft.to
      ? 'Shuru-r tarikh shesher age hote hobe.'
      : draft.to > today
        ? 'Bhobisshot-er tarikh hobe na.'
        : bucket === 'day' && days > 366
          ? 'Daily report-e max 366 din. Monthly beche nin.'
          : days > 1100
            ? 'Max 3 bochor.'
            : '';

  const load = useCallback(async () => {
    setRows(null);
    setSummary(null);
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
    setRows(report.state === 'ok' ? report.data : []);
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
      setMessage({ tone: 'danger', text: 'Export audit log-e lekha jayni, tai CSV deya holo na.' });
      return;
    }
    downloadCsv(`opurnota-${report}-${range.from}-to-${range.to}.csv`, toCsv(list, columns));
    setMessage({ tone: 'ok', text: 'CSV download hoyeche, audit log-e lekha hoyeche.' });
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
      <PageHeader
        title="Reports & settlement"
        description="Shudhu dekha (read-only). Live taka ledger theke hisab, kono live niyom ba balance bodlay na. Shob tarikh Dhaka time, shob poriman taka."
      />
      <div className="grid gap-4">
        {problem === 'missing' && (
          <Notice tone="warn" title="Report function ekhono nei">
            Sandbox migration 20261216000000_finance_reports.sql apply hoyni. Apply hole report dekhabe.
          </Notice>
        )}
        {problem === 'error' && <Notice tone="danger">Report load kora jayni. Tarikh check kore abar chesta korun.</Notice>}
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
            <Field label="Theke">
              <Input type="date" value={draft.from} max={today} onChange={(e) => setDraft({ ...draft, from: e.target.value })} />
            </Field>
            <Field label="Porjonto">
              <Input type="date" value={draft.to} max={today} onChange={(e) => setDraft({ ...draft, to: e.target.value })} />
            </Field>
            <Button variant="secondary" disabled={!!draftError} onClick={() => apply(draft)}>
              Dekhao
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
          <Stat label="Guest khoroch" value={t ? taka(t.spend) : '…'} hint={t ? `Refund ${taka(t.refund)}` : undefined} />
          <Stat label="Listener aay" value={t ? taka(t.earning) : '…'} hint={t ? `${t.minutes} paid minute` : undefined} />
          <Stat label="Platform share" value={t ? taka(t.platform) : '…'} hint={t ? `Penalty ${taka(t.penalty)} soho` : undefined} />
          <Stat
            label="Net platform result"
            value={profit ? taka(profit.net_result_paisa) : '…'}
            hint="Platform share − upohar − admin credit − reward − direct khoroch"
          />
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-ink">Marketing profit protection ({profit ? profit.share_bps / 100 : 20}% view)</h2>
              {profit && <Badge tone={profit.within_limit ? 'ok' : 'danger'}>{profit.within_limit ? 'Limit-er moddhe' : 'Limit par hoyeche'}</Badge>}
            </div>
            {profit && t ? (
              <dl className="grid gap-2 text-sm">
                <Row label="Guest khoroch" value={taka(t.spend)} />
                <Row label="− Listener aay" value={taka(t.earning)} />
                <Row label={`− Direct khoroch (${taka(profit.expense_per_minute_paisa)}/minute)`} value={taka(t.expense)} />
                <Row label="− Guest refund" value={taka(t.refund)} />
                <Row label="= Contribution" value={taka(profit.contribution_paisa)} strong />
                <Row label={`Reward limit (${profit.share_bps / 100}%)`} value={taka(profit.reward_limit_paisa)} />
                <Row
                  label="Reward/referral khoroch"
                  value={`${taka(profit.reward_cost_paisa)}${usedPct !== null ? ` (${usedPct}%)` : ''}`}
                  strong
                />
              </dl>
            ) : (
              <p className="text-sm text-ink-soft">Load hocche…</p>
            )}
            {summary && !summary.sources.rewards && (
              <p className="mt-3 text-xs text-ink-soft">V3 reward table ekhono nei, tai reward khoroch 0. Per-minute khoroch Rewards page-e admin set kore.</p>
            )}
          </Card>

          <Card>
            <h2 className="mb-3 text-base font-bold text-ink">Ekhon baki (aj porjonto)</h2>
            {open ? (
              <dl className="grid gap-2 text-sm">
                <Row label={`Pending payout (${open.payout_pending_count} ti)`} value={taka(open.payout_pending_paisa)} strong />
                <Row label="Listener wallet mot" value={taka(open.listener_wallets_paisa)} />
                <Row label="Guest wallet mot" value={taka(open.guest_wallets_paisa)} />
                <Row label="Listener due (baki penalty)" value={taka(open.due_open_paisa)} />
                <Row label="Reward hold-e" value={taka(open.reward_held_paisa)} />
              </dl>
            ) : (
              <p className="text-sm text-ink-soft">Load hocche…</p>
            )}
            {summary && !summary.sources.booking && (
              <p className="mt-3 text-xs text-ink-soft">Booking backend ekhono nei, tai penalty/due 0.</p>
            )}
            <p className="mt-3 text-sm">
              <Link href="/payouts" className="font-semibold text-primary-ink underline">Payouts page-e jan</Link> paid/reject korte (karon soho, audit log-e jay).
            </p>
          </Card>
        </div>

        <Card className="p-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-4">
            <h2 className="text-base font-bold text-ink">{bucket === 'day' ? 'Daily report' : 'Monthly report'}</h2>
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
            <p className="px-5 py-6 text-sm text-ink-soft">Load hocche…</p>
          ) : rows.length === 0 ? (
            <div className="p-5"><EmptyState>Ei shomoye kono hisab nei.</EmptyState></div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[72rem] text-right text-sm tabular-nums">
                <thead className="bg-surface-2 text-xs text-ink-soft">
                  <tr>
                    <th className="sticky left-0 bg-surface-2 px-3 py-2 text-left">{bucket === 'day' ? 'Tarikh' : 'Mash'}</th>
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
              <p className="text-xs text-ink-soft">Ei shomoyer aay/payout, ar ekhonkar wallet, pending payout, due o KYC.</p>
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
            <p className="px-5 py-6 text-sm text-ink-soft">Load hocche…</p>
          ) : settlement.length === 0 ? (
            <div className="p-5"><EmptyState>Kono Listener-er hisab nei.</EmptyState></div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[60rem] text-right text-sm tabular-nums">
                <thead className="bg-surface-2 text-xs text-ink-soft">
                  <tr>
                    <th className="px-3 py-2 text-left">Listener</th>
                    <th className="px-3 py-2">Aay</th>
                    <th className="px-3 py-2">Upohar + reward</th>
                    <th className="px-3 py-2" title="Booking penalty, due adai, reversal">Booking adj.</th>
                    <th className="px-3 py-2">Payout paid</th>
                    <th className="px-3 py-2">Pending payout</th>
                    <th className="px-3 py-2">Wallet</th>
                    <th className="px-3 py-2">Due</th>
                    <th className="px-3 py-2 text-left">KYC</th>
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
                          {r.kyc_verified ? 'Verified' : 'Nei'}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        {!canExport && <Notice>CSV export-er permission (finance.export) shudhu Owner ar Finance role-er.</Notice>}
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
