'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { RequirePermission } from '@/src/components/AdminShell';
import { useAdminSession } from '@/src/lib/admin-session';
import {
  BOOKING_STATUS,
  bookingErrorText,
  createDemoBookingSource,
  holdsTime,
  liveBookingSource,
  type AdminBookingOverview,
  type AdminBookingSource,
  type Booking,
  type SettlementRecord,
} from '@/src/lib/bookings';
import { dhakaTime, taka } from '@/src/lib/format';
import { adminEnvironment } from '@/src/lib/supabase';
import { Badge, Button, Card, cx, EmptyState, Notice, PageHeader, Stat } from '@/src/ui/primitives';
import { ReasonDialog } from '@/src/ui/ReasonDialog';

const TABS = [
  { id: 'upcoming', label: "সামনে" },
  { id: 'noshow', label: "অনুপস্থিতি পর্যালোচনা" },
  { id: 'dues', label: "জরিমানা & বকেয়া" },
  { id: 'history', label: "সব বুকিং" },
  { id: 'audit', label: "বুকিং লগ" },
] as const;
type Tab = (typeof TABS)[number]['id'];

type Pending =
  | { kind: 'cancel'; booking: Booking }
  | { kind: 'confirm' | 'reverse'; record: SettlementRecord };

export default function BookingsPage() {
  return (
    <RequirePermission permission="bookings.read">
      <Bookings />
    </RequirePermission>
  );
}

function Bookings() {
  const { can } = useAdminSession();
  const canManage = can('bookings.manage');
  const [source, setSource] = useState<AdminBookingSource>(liveBookingSource);
  const [data, setData] = useState<AdminBookingOverview | null>(null);
  const [state, setState] = useState<'loading' | 'ok' | 'missing' | 'error'>('loading');
  const [tab, setTab] = useState<Tab>('upcoming');
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    const result = await source.overview();
    if (result.state === 'ok') {
      setData(result.data);
      setState('ok');
    } else {
      setData(null);
      setState(result.state);
    }
  }, [source]);

  useEffect(() => {
    setState('loading');
    void load();
  }, [load]);

  const name = useCallback((id: string) => data?.names?.[id] ?? id.slice(0, 8), [data]);
  const now = Date.now();

  const lists = useMemo(() => {
    const bookings = [...(data?.bookings ?? [])].sort((a, b) => a.startsAt - b.startsAt);
    return {
      upcoming: bookings.filter((b) => holdsTime(b) && b.endsAt >= now),
      all: [...bookings].reverse(),
      noShows: (data?.settlements ?? []).filter((s) => s.penaltyDebitPaisa + s.penaltyDuePaisa > 0 || s.review !== 'none'),
      pendingReview: (data?.settlements ?? []).filter((s) => s.review === 'pending'),
      dues: Object.entries(data?.dues ?? {}).filter(([, paisa]) => paisa > 0),
      earlyEnds: Object.entries(data?.earlyEnds ?? {}).filter(([, n]) => n > 0),
    };
  }, [data, now]);

  async function confirm(reason: string) {
    if (!pending) return;
    setBusy(true);
    setError('');
    const result =
      pending.kind === 'cancel'
        ? await source.cancel(pending.booking.id, reason)
        : await source.reviewNoShow(pending.record.bookingId, pending.kind, reason);
    setBusy(false);
    if (result.state !== 'ok') {
      setError(result.state === 'missing' ? 'বুকিং সার্ভার এখনও নেই।' : bookingErrorText(result.message));
      return;
    }
    setMessage(
      pending.kind === 'cancel'
        ? 'বুকিং বাতিল হয়েছে। অতিথি পুরো টাকা ফেরত পাবেন। নিরীক্ষা লগে লেখা হয়েছে।'
        : pending.kind === 'reverse'
          ? 'অনুপস্থিতির সিদ্ধান্ত ফিরিয়ে নেওয়া হয়েছে। জরিমানা ফেরত, বাকি বকেয়া বাতিল এবং অতিথির টাকা ফেরত বহাল আছে।'
          : 'অনুপস্থিতি নিশ্চিত হয়েছে।',
    );
    setPending(null);
    await load();
  }

  const demo = source.kind === 'demo';

  return (
    <>
      <div className="mb-5 rounded-2xl border border-line bg-gradient-to-br from-primary/10 via-surface to-surface p-4 sm:p-6">
        <PageHeader
        title="বুকিং"
        description="সংরক্ষিত সেশন, অ্যাডমিনের বাতিল, সম্পূর্ণ টাকা ফেরত, শ্রোতার অনুপস্থিতি পর্যালোচনা, জরিমানা ও বকেয়া। প্রতিটি পদক্ষেপের কারণ নিরীক্ষা লগে লেখা হয়।"
        actions={demo ? <Badge tone="warn">নমুনা data</Badge> : undefined}
      />
      </div>
      <div className="grid gap-4">
        {state === 'missing' && (
          <Notice tone="warn" title="বুকিং সার্ভার এখনও চালু হয়নি">
            বুকিং সময়সীমা-er সার্ভার function (admin_booking_overview, admin_booking_cancel, admin_booking_review_no_show) স্টেজিং-এ আসলে এই পৃষ্ঠা লাইভ data দেখাবে.
            {adminEnvironment !== 'production' && (
              <div className="mt-2">
                <Button variant="secondary" onClick={() => setSource(createDemoBookingSource())}>নমুনা data দিয়ে দেখুন</Button>
              </div>
            )}
          </Notice>
        )}
        {demo && <Notice tone="warn">নমুনা mode: শুধু এই browser tab-এ. কিছু সংরক্ষণ হয় না, কোনো টাকা nore না.</Notice>}
        {state === 'error' && <Notice tone="danger">বুকিং data লোড করা যায়নি. আবার লোড করুন.</Notice>}
        {message && <Notice tone="ok">{message}</Notice>}
        {!canManage && state === 'ok' && <Notice>আপনার শুধু দেখার অনুমতি আছে. বাতিল আর অনুপস্থিতি পর্যালোচনা মালিক বা পরিচালনা বিভাগ ভূমিকার কাজ.</Notice>}

        {state === 'ok' && data && (
          <>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <Stat label="আসন্ন বুকিং" value={lists.upcoming.length} />
              <Stat label="অনুপস্থিতি পর্যালোচনা বাকি" value={lists.pendingReview.length} />
              <Stat label="শ্রোতা বকেয়া (মোট)" value={taka(lists.dues.reduce((sum, [, p]) => sum + p, 0))} hint="পরবর্তী আয় থেকে কেটে নেওয়া হবে" />
              <Stat label="আগে সমাপ্তি (শ্রোতা)" value={lists.earlyEnds.reduce((sum, [, n]) => sum + n, 0)} hint="পর্যালোচনার জন্য, স্বয়ংক্রিয়ভাবে জরিমানা নেই" />
            </div>

            <div role="tablist" className="inline-flex w-fit flex-wrap rounded-xl border border-line bg-surface p-1">
              {TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === t.id}
                  onClick={() => setTab(t.id)}
                  className={cx('rounded-lg px-4 py-2 text-sm font-semibold', tab === t.id ? 'bg-primary text-on-primary' : 'text-ink-soft hover:text-ink')}
                >
                  {t.label}
                  {t.id === 'noshow' && lists.pendingReview.length > 0 && ` (${lists.pendingReview.length})`}
                </button>
              ))}
            </div>

            {tab === 'upcoming' && (
              <BookingTable rows={lists.upcoming} name={name} canManage={canManage} onCancel={(b) => setPending({ kind: 'cancel', booking: b })} />
            )}
            {tab === 'history' && <BookingTable rows={lists.all} name={name} canManage={canManage} onCancel={(b) => setPending({ kind: 'cancel', booking: b })} />}

            {tab === 'noshow' && (
              <Card className="grid gap-3">
                <p className="text-sm text-ink-soft">
                  শ্রোতা 5 মিনিটের মধ্যে না আসলে অনুপস্থিতি: অতিথি সম্পূর্ণ টাকা ফেরত, শ্রোতার 10% জরিমানা (platform revenue). ফিরিয়ে দিন করলে জরিমানা ফেরত যায়, বাকি বকেয়া বাতিল হয়, অতিথির টাকা ফেরত থাকে (বুকিং-খোলা-07).
                </p>
                {lists.noShows.length === 0 ? (
                  <EmptyState>কোনো অনুপস্থিতির রেকর্ড নেই.</EmptyState>
                ) : (
                  lists.noShows.map((s) => (
                    <div key={s.bookingId} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line p-3">
                      <div className="text-sm">
                        <p className="font-semibold">
                          {s.bookingId} · {name(s.listenerId)} → {name(s.guestId)}
                        </p>
                        <p className="text-ink-soft">
                          {s.outcome === 'both_no_show' ? "Dujonei আসে নেই" : "শ্রোতা অনুপস্থিতি"} · {dhakaTime(new Date(s.settledAt).toISOString())}
                        </p>
                        <p className="mt-1 tabular-nums">
                          অতিথির টাকা ফেরত {taka(s.guestRefundPaisa)} · জরিমানা {taka(s.listenerPenaltyPaisa)} (কাটা {taka(s.penaltyDebitPaisa)}, বকেয়া {taka(s.penaltyDuePaisa)})
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge tone={s.review === 'pending' ? 'warn' : s.review === 'reversed' ? 'primary' : 'neutral'}>
                          {s.review === 'pending' ? "পর্যালোচনা বাকি" : s.review === 'reversed' ? "ফিরিয়ে দেওয়া" : s.review === 'confirmed' ? 'Confirmed' : '—'}
                        </Badge>
                        {canManage && s.review === 'pending' && (
                          <>
                            <Button variant="secondary" onClick={() => setPending({ kind: 'confirm', record: s })}>নিশ্চিত করুন</Button>
                            <Button variant="danger" onClick={() => setPending({ kind: 'reverse', record: s })}>ফিরিয়ে দিন</Button>
                          </>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </Card>
            )}

            {tab === 'dues' && (
              <div className="grid gap-4 lg:grid-cols-2">
                <Card>
                  <h2 className="mb-3 text-sm font-bold">শ্রোতা বকেয়া (জরিমানা বাকি)</h2>
                  {lists.dues.length === 0 ? (
                    <EmptyState>কোনো বকেয়া নেই.</EmptyState>
                  ) : (
                    <ul className="grid gap-2 text-sm">
                      {lists.dues.map(([id, paisa]) => (
                        <li key={id} className="flex justify-between rounded-xl bg-surface-2 px-3 py-2">
                          <span>{name(id)}</span>
                          <span className="font-semibold tabular-nums">{taka(paisa)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="mt-3 text-xs text-ink-soft">বকেয়া শ্রোতার পরের সব আয় থেকে স্বয়ংক্রিয়ভাবে কাটা হয় (DECISION-002).</p>
                </Card>
                <Card>
                  <h2 className="mb-3 text-sm font-bold">আগে সমাপ্তি (শ্রোতা আগে শেষ করেছে)</h2>
                  {lists.earlyEnds.length === 0 ? (
                    <EmptyState>কোনো আগে সমাপ্তি নেই.</EmptyState>
                  ) : (
                    <ul className="grid gap-2 text-sm">
                      {lists.earlyEnds.map(([id, n]) => (
                        <li key={id} className="flex justify-between rounded-xl bg-surface-2 px-3 py-2">
                          <span>{name(id)}</span>
                          <span className="font-semibold tabular-nums">{n} বার</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="mt-3 text-xs text-ink-soft">Barbar হলে অ্যাকাউন্ট পর্যালোচনা করুন (ব্যবহারকারী পৃষ্ঠা থেকে স্থগিত).</p>
                </Card>
              </div>
            )}

            {tab === 'audit' && (
              <Card>
                {data.audit.length === 0 ? (
                  <EmptyState>কোনো রেকর্ড নেই.</EmptyState>
                ) : (
                  <ul className="grid gap-2 text-sm">
                    {data.audit.map((a, i) => (
                      <li key={i} className="rounded-xl border border-line px-3 py-2">
                        <p className="font-semibold">{a.action} · {a.target}</p>
                        <p className="text-ink-soft">{dhakaTime(new Date(a.at).toISOString())} · {a.actor}</p>
                        <p className="mt-1">{a.reason}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            )}
          </>
        )}
        {state === 'loading' && <p role="status" className="text-sm text-ink-soft">লোড হচ্ছে…</p>}
      </div>

      <ReasonDialog
        open={pending !== null}
        title={
          pending?.kind === 'cancel' ? "বুকিং বাতিল করবেন?" :
          pending?.kind === 'reverse' ? "অনুপস্থিতি ফিরিয়ে দিন করবেন?" : "অনুপস্থিতি নিশ্চিত করুন করবেন?"
        }
        summary={
          pending?.kind === 'cancel' ? (
            <>
              {pending.booking.id} · {name(pending.booking.guestId)} · {dhakaTime(new Date(pending.booking.startsAt).toISOString())}
              <br />অতিথি পুরো {taka(pending.booking.reservedPaisa)} ফেরত পাবে. শুধু যাচাইকৃত কারণে অ্যাডমিন বাতিল করুন.
            </>
          ) : pending?.kind === 'reverse' ? (
            <>
              {pending.record.bookingId}: কাটা জরিমানা {taka(pending.record.penaltyDebitPaisa)} শ্রোতাকে ফেরত, বাকি বকেয়া {taka(pending.record.penaltyDuePaisa)} বাতিল. অতিথির টাকা ফেরত {taka(pending.record.guestRefundPaisa)} থাকবে.
            </>
          ) : pending ? (
            <>{pending.record.bookingId}: জরিমানা {taka(pending.record.listenerPenaltyPaisa)} থাকবে.</>
          ) : null
        }
        confirmLabel={pending?.kind === 'cancel' ? "বাতিল + সম্পূর্ণ টাকা ফেরত" : pending?.kind === 'reverse' ? "ফিরিয়ে দিন" : "নিশ্চিত করুন"}
        danger={pending?.kind !== 'confirm'}
        busy={busy}
        error={error}
        onConfirm={(reason) => void confirm(reason)}
        onClose={() => { setPending(null); setError(''); }}
      />
    </>
  );
}

function BookingTable({
  rows,
  name,
  canManage,
  onCancel,
}: {
  rows: Booking[];
  name: (id: string) => string;
  canManage: boolean;
  onCancel: (booking: Booking) => void;
}) {
  if (!rows.length) return <EmptyState>কোনো বুকিং নেই.</EmptyState>;
  return (
    <Card className="overflow-x-auto p-0">
      <table className="w-full min-w-[48rem] text-left text-sm">
        <thead className="border-b border-line text-xs uppercase tracking-wide text-ink-soft">
          <tr>
            <th className="px-4 py-3">বুকিং</th>
            <th className="px-4 py-3">সময় (Dhaka)</th>
            <th className="px-4 py-3">শ্রোতা → অতিথি</th>
            <th className="px-4 py-3">Mode</th>
            <th className="px-4 py-3 text-right">Reserved</th>
            <th className="px-4 py-3">অবস্থা</th>
            <th className="px-4 py-3" />
          </tr>
        </thead>
        <tbody>
          {rows.map((b) => (
            <tr key={b.id} className="border-b border-line last:border-0">
              <td className="px-4 py-3 font-semibold">{b.id}</td>
              <td className="px-4 py-3">
                {dhakaTime(new Date(b.startsAt).toISOString())}
                <span className="block text-xs text-ink-soft">{Math.round((b.endsAt - b.startsAt) / 60000)} মিনিট{b.extensions ? ` · +${b.extensions} extension` : ''}</span>
              </td>
              <td className="px-4 py-3">{name(b.listenerId)} → {name(b.guestId)}</td>
              <td className="px-4 py-3">{b.media === 'video' ? "অডিও+ভিডিও" : "অডিও"}</td>
              <td className="px-4 py-3 text-right tabular-nums">{taka(b.reservedPaisa)}</td>
              <td className="px-4 py-3"><Badge tone={BOOKING_STATUS[b.status].tone}>{BOOKING_STATUS[b.status].label}</Badge></td>
              <td className="px-4 py-3 text-right">
                {canManage && b.status === 'confirmed' && (
                  <Button variant="secondary" onClick={() => onCancel(b)}>বাতিল (টাকা ফেরত)</Button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
