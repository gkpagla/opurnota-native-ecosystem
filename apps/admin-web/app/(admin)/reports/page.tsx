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
    { label: "আজ", range: { from: today, to: today } },
    { label: "এই মাস", range: { from: monthStart(today), to: today } },
    { label: "গত মাস", range: { from: monthStart(lastMonthEnd), to: lastMonthEnd } },
    { label: "শেষ 30 দিন", range: { from: addDays(today, -29), to: today } },
  ];
}

const REPORT_COLUMNS: { key: keyof ReportRow; label: string; hint: string }[] = [
  { key: 'guest_spend_paisa', label: "অতিথির খরচ", hint: "সেশন ফি (instant + বুকিং)" },
  { key: 'guest_refund_paisa', label: "অতিথির টাকা ফেরত", hint: "অতিথিকে ফেরত" },
  { key: 'listener_earning_paisa', label: "শ্রোতার আয়", hint: "Connected সময়-er আয়" },
  { key: 'platform_paisa', label: "প্ল্যাটফর্মের অংশ", hint: "লাইভ লেজারে প্ল্যাটফর্মের রেকর্ড (জরিমানাসহ)" },
  { key: 'penalty_paisa', label: "অনুপস্থিতির জরিমানা", hint: "বুকিং 10% জরিমানা" },
  { key: 'due_created_paisa', label: "নতুন বকেয়া", hint: "ব্যালেন্স না thakay বকেয়া হয়েছে" },
  { key: 'due_recovered_paisa', label: "বকেয়া আদায়", hint: "পরবর্তী আয় থেকে কাটা" },
  { key: 'listener_gift_paisa', label: "মাসিক উপহার", hint: "লাইভ monthly gift" },
  { key: 'reward_cost_paisa', label: "Reward/referral খরচ", hint: "V3 পুরস্কার, ফিরিয়ে দিন বাদ" },
  { key: 'reward_released_paisa', label: "পুরস্কার ওয়ালেটে", hint: "পুরস্কার ওয়ালেটে transfer" },
  { key: 'admin_credit_paisa', label: "অ্যাডমিনের জমা", hint: "অতিথি ওয়ালেট জমা (কারণসহ)" },
  { key: 'topup_paisa', label: "টাকা যোগ", hint: "অনুমোদিত অতিথি জমা" },
  { key: 'payout_requested_paisa', label: "উত্তোলনের অনুরোধ", hint: "শ্রোতা উত্তোলন অনুরোধ" },
  { key: 'payout_paid_paisa', label: "উত্তোলন পরিশোধিত", hint: "পরিশোধিত mark করা (bKash/Nagad/Rocket)" },
  { key: 'payout_returned_paisa', label: "উত্তোলনের টাকা ফেরত", hint: "বাতিল করে ওয়ালেটে ফেরত" },
  { key: 'direct_expense_paisa', label: "সরাসরি খরচ", hint: "পরিশোধিত মিনিট × অ্যাডমিন নির্ধারিত প্রতি মিনিট খরচ" },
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
      ? 'শুরুর তারিখ শেষের তারিখের আগে হতে হবে।'
      : draft.to > today
        ? 'ভবিষ্যতের তারিখ দেওয়া যাবে না।'
        : bucket === 'day' && days > 366
          ? "Daily প্রতিবেদনে max 366 দিন. Monthly beche nin."
          : days > 1100
            ? "Max 3 বছর."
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
      setMessage({ tone: 'danger', text: "রপ্তানি নিরীক্ষা লগে লেখা যায়নি, তাই CSV দেওয়া holo না." });
      return;
    }
    downloadCsv(`opurnota-${report}-${range.from}-to-${range.to}.csv`, toCsv(list, columns));
    setMessage({ tone: 'ok', text: "CSV download হয়েছে, নিরীক্ষা লগে লেখা হয়েছে." });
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
        title="প্রতিবেদন ও নিষ্পত্তি"
        description="শুধু দেখার জন্য। লাইভ টাকার লেজার থেকে হিসাব দেখানো হয়। লাইভ নিয়ম বা ব্যালেন্স বদলায় না। তারিখ ও সময় ঢাকার সময় অনুযায়ী, পরিমাণ টাকায়।"
      />
      </div>
      <div className="grid gap-4">
        {problem === 'missing' && (
          <Notice tone="warn" title="প্রতিবেদন function এখনও নেই">
            পরীক্ষামূলক পরিবেশ মাইগ্রেশন 20261216000000_finance_reports.sql প্রয়োগ হয়নি. Apply হলে প্রতিবেদন দেখাবে.
          </Notice>
        )}
        {problem === 'error' && <Notice tone="danger">প্রতিবেদন লোড করা যায়নি. তারিখ check করে আবার চেষ্টা করুন.</Notice>}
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
            <Field label="থেকে">
              <Input type="date" value={draft.from} max={today} onChange={(e) => setDraft({ ...draft, from: e.target.value })} />
            </Field>
            <Field label="পর্যন্ত">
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
          <Stat label="অতিথির খরচ" value={t ? taka(t.spend) : '…'} hint={t ? `টাকা ফেরত ${taka(t.refund)}` : undefined} />
          <Stat label="শ্রোতার আয়" value={t ? taka(t.earning) : '…'} hint={t ? `${t.minutes} পরিশোধিত মিনিট` : undefined} />
          <Stat label="প্ল্যাটফর্মের অংশ" value={t ? taka(t.platform) : '…'} hint={t ? `জরিমানা ${taka(t.penalty)} সহ` : undefined} />
          <Stat
            label="Net platform result"
            value={profit ? taka(profit.net_result_paisa) : '…'}
            hint="প্ল্যাটফর্মের অংশ − উপহার − অ্যাডমিনের জমা − পুরস্কার − সরাসরি খরচ"
          />
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-ink">Marketing মুনাফা সুরক্ষা ({profit ? profit.share_bps / 100 : 20}% দেখুন)</h2>
              {profit && <Badge tone={profit.within_limit ? 'ok' : 'danger'}>{profit.within_limit ? "সীমার মধ্যে" : "সীমা অতিক্রম করেছে"}</Badge>}
            </div>
            {profit && t ? (
              <dl className="grid gap-2 text-sm">
                <Row label="অতিথির খরচ" value={taka(t.spend)} />
                <Row label="− শ্রোতার আয়" value={taka(t.earning)} />
                <Row label={`− সরাসরি খরচ (${taka(profit.expense_per_minute_paisa)}/মিনিট)`} value={taka(t.expense)} />
                <Row label="− অতিথির টাকা ফেরত" value={taka(t.refund)} />
                <Row label="= অবদান" value={taka(profit.contribution_paisa)} strong />
                <Row label={`পুরস্কার limit (${profit.share_bps / 100}%)`} value={taka(profit.reward_limit_paisa)} />
                <Row
                  label="Reward/referral খরচ"
                  value={`${taka(profit.reward_cost_paisa)}${usedPct !== null ? ` (${usedPct}%)` : ''}`}
                  strong
                />
              </dl>
            ) : (
              <p className="text-sm text-ink-soft">লোড হচ্ছে…</p>
            )}
            {summary && !summary.sources.rewards && (
              <p className="mt-3 text-xs text-ink-soft">V3 পুরস্কার table এখনও নেই, তাই পুরস্কার খরচ 0. প্রতি মিনিট খরচ পুরস্কার পৃষ্ঠায় অ্যাডমিন set করে.</p>
            )}
          </Card>

          <Card>
            <h2 className="mb-3 text-base font-bold text-ink">এখন বাকি (aj পর্যন্ত)</h2>
            {open ? (
              <dl className="grid gap-2 text-sm">
                <Row label={`অপেক্ষমাণ উত্তোলন (${open.payout_pending_count} ti)`} value={taka(open.payout_pending_paisa)} strong />
                <Row label="শ্রোতা ওয়ালেট মোট" value={taka(open.listener_wallets_paisa)} />
                <Row label="অতিথি ওয়ালেট মোট" value={taka(open.guest_wallets_paisa)} />
                <Row label="শ্রোতা বকেয়া (বাকি জরিমানা)" value={taka(open.due_open_paisa)} />
                <Row label="পুরস্কার অপেক্ষা-এ" value={taka(open.reward_held_paisa)} />
              </dl>
            ) : (
              <p className="text-sm text-ink-soft">লোড হচ্ছে…</p>
            )}
            {summary && !summary.sources.booking && (
              <p className="mt-3 text-xs text-ink-soft">বুকিং backend এখনও নেই, তাই penalty/due 0.</p>
            )}
            <p className="mt-3 text-sm">
              <Link href="/payouts" className="font-semibold text-primary-ink underline">উত্তোলন পৃষ্ঠায় যান</Link> paid/reject করতে (কারণসহ, নিরীক্ষা লগে যায়).
            </p>
          </Card>
        </div>

        <Card className="p-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-4">
            <h2 className="text-base font-bold text-ink">{bucket === 'day' ? "Daily প্রতিবেদন" : "Monthly প্রতিবেদন"}</h2>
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
            <p className="px-5 py-6 text-sm text-ink-soft">লোড হচ্ছে…</p>
          ) : rows.length === 0 ? (
            <div className="p-5"><EmptyState>এই সময়ে কোনো হিসাব নেই.</EmptyState></div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[72rem] text-right text-sm tabular-nums">
                <thead className="bg-surface-2 text-xs text-ink-soft">
                  <tr>
                    <th className="sticky left-0 bg-surface-2 px-3 py-2 text-left">{bucket === 'day' ? "তারিখ" : "মাস"}</th>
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
              <h2 className="text-base font-bold text-ink">শ্রোতা নিষ্পত্তি</h2>
              <p className="text-xs text-ink-soft">এই সময়ের আয় ও উত্তোলন, আর এখনকার ওয়ালেট, অপেক্ষমাণ উত্তোলন, বকেয়া ও পরিচয় যাচাই.</p>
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
            <p className="px-5 py-6 text-sm text-ink-soft">লোড হচ্ছে…</p>
          ) : settlement.length === 0 ? (
            <div className="p-5"><EmptyState>কোনো শ্রোতার হিসাব নেই.</EmptyState></div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[60rem] text-right text-sm tabular-nums">
                <thead className="bg-surface-2 text-xs text-ink-soft">
                  <tr>
                    <th className="px-3 py-2 text-left">শ্রোতা</th>
                    <th className="px-3 py-2">আয়</th>
                    <th className="px-3 py-2">উপহার + পুরস্কার</th>
                    <th className="px-3 py-2" title="বুকিং জরিমানা, বকেয়া আদায়, reversal">বুকিং adj.</th>
                    <th className="px-3 py-2">উত্তোলন পরিশোধিত</th>
                    <th className="px-3 py-2">অপেক্ষমাণ উত্তোলন</th>
                    <th className="px-3 py-2">ওয়ালেট</th>
                    <th className="px-3 py-2">বকেয়া</th>
                    <th className="px-3 py-2 text-left">পরিচয় যাচাই</th>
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
                          {r.kyc_verified ? "যাচাইকৃত" : "নেই"}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        {!canExport && <Notice>CSV রপ্তানি-er অনুমতি (finance.export) শুধু মালিক আর অর্থ বিভাগ ভূমিকার.</Notice>}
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
