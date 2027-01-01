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
import { useKeptState } from '@/src/lib/nav';

const TABS = [
  { id: 'upcoming', label: "Upcoming" },
  { id: 'noshow', label: "No-show review" },
  { id: 'dues', label: "Penalties & dues" },
  { id: 'history', label: "All bookings" },
  { id: 'audit', label: "Booking log" },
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
  const [tab, setTab] = useKeptState<Tab>('tab', 'upcoming');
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
      setError(result.state === 'missing' ? 'The booking server is not available yet.' : bookingErrorText(result.message));
      return;
    }
    setMessage(
      pending.kind === 'cancel'
        ? 'Booking cancelled. The Guest gets a full refund. Written to the audit log.'
        : pending.kind === 'reverse'
          ? 'The no-show decision was reversed. The penalty is returned, the remaining due is cancelled and the Guest’s refund stays.'
          : 'No-show confirmed.',
    );
    setPending(null);
    await load();
  }

  const demo = source.kind === 'demo';

  return (
    <>
      <div className="mb-5 rounded-2xl border border-line bg-gradient-to-br from-primary/10 via-surface to-surface p-4 sm:p-6">
        <PageHeader
        title="Booking"
        description="Saved sessions, admin cancellations, full refunds, Listener no-show review, penalties and dues. Every step’s reason is written to the audit log."
        actions={demo ? <Badge tone="warn">Sample data</Badge> : undefined}
      />
      </div>
      <div className="grid gap-4">
        {state === 'missing' && (
          <Notice tone="warn" title="The booking server is not live yet">
            When the booking time-slot server functions (admin_booking_overview, admin_booking_cancel, admin_booking_review_no_show) reach staging, this page will show live data.
            {adminEnvironment !== 'production' && (
              <div className="mt-2">
                <Button variant="secondary" onClick={() => setSource(createDemoBookingSource())}>Preview with sample data</Button>
              </div>
            )}
          </Notice>
        )}
        {demo && <Notice tone="warn">Sample mode: this browser tab only. Nothing is saved and no money moves.</Notice>}
        {state === 'error' && <Notice tone="danger">Could not load booking data. Reload.</Notice>}
        {message && <Notice tone="ok">{message}</Notice>}
        {!canManage && state === 'ok' && <Notice>You have view-only access. Cancel and no-show review are for the Owner or Operations role.</Notice>}

        {state === 'ok' && data && (
          <>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <Stat label="Upcoming bookings" value={lists.upcoming.length} />
              <Stat label="No-show review pending" value={lists.pendingReview.length} />
              <Stat label="Listener dues (total)" value={taka(lists.dues.reduce((sum, [, p]) => sum + p, 0))} hint="Will be deducted from future earnings" />
              <Stat label="Early end (Listener)" value={lists.earlyEnds.reduce((sum, [, n]) => sum + n, 0)} hint="for review, no automatic penalty" />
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
                  Listener does not arrive within 5 minutes = no-show: Guest gets a full refund, Listener gets a 10% penalty (platform revenue). Reversing the no-show returns the penalty, cancels the remaining due, and the Guest keeps the refund (booking-open-07).
                </p>
                {lists.noShows.length === 0 ? (
                  <EmptyState>No no-show records.</EmptyState>
                ) : (
                  lists.noShows.map((s) => (
                    <div key={s.bookingId} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line p-3">
                      <div className="text-sm">
                        <p className="font-semibold">
                          {s.bookingId} · {name(s.listenerId)} → {name(s.guestId)}
                        </p>
                        <p className="text-ink-soft">
                          {s.outcome === 'both_no_show' ? "Neither showed up" : "Listener no-show"} · {dhakaTime(new Date(s.settledAt).toISOString())}
                        </p>
                        <p className="mt-1 tabular-nums">
                          Guest refund {taka(s.guestRefundPaisa)} · penalty {taka(s.listenerPenaltyPaisa)} (deducted {taka(s.penaltyDebitPaisa)}, due {taka(s.penaltyDuePaisa)})
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge tone={s.review === 'pending' ? 'warn' : s.review === 'reversed' ? 'primary' : 'neutral'}>
                          {s.review === 'pending' ? "Review pending" : s.review === 'reversed' ? "Reversed" : s.review === 'confirmed' ? 'Confirmed' : '—'}
                        </Badge>
                        {canManage && s.review === 'pending' && (
                          <>
                            <Button variant="secondary" onClick={() => setPending({ kind: 'confirm', record: s })}>Confirm</Button>
                            <Button variant="danger" onClick={() => setPending({ kind: 'reverse', record: s })}>Reverse</Button>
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
                  <h2 className="mb-3 text-sm font-bold">Listener dues (penalty remaining)</h2>
                  {lists.dues.length === 0 ? (
                    <EmptyState>No dues.</EmptyState>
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
                  <p className="mt-3 text-xs text-ink-soft">Dues are deducted automatically from all of the Listener’s future earnings (DECISION-002).</p>
                </Card>
                <Card>
                  <h2 className="mb-3 text-sm font-bold">Early end (Listener ended early)</h2>
                  {lists.earlyEnds.length === 0 ? (
                    <EmptyState>No early ends.</EmptyState>
                  ) : (
                    <ul className="grid gap-2 text-sm">
                      {lists.earlyEnds.map(([id, n]) => (
                        <li key={id} className="flex justify-between rounded-xl bg-surface-2 px-3 py-2">
                          <span>{name(id)}</span>
                          <span className="font-semibold tabular-nums">{n} times</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="mt-3 text-xs text-ink-soft">If repeated, review the account (suspend from the Users page).</p>
                </Card>
              </div>
            )}

            {tab === 'audit' && (
              <Card>
                {data.audit.length === 0 ? (
                  <EmptyState>No records.</EmptyState>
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
        {state === 'loading' && <p role="status" className="text-sm text-ink-soft">Loading…</p>}
      </div>

      <ReasonDialog
        reasons={pending?.kind === "cancel" ? ["ব্যবহারকারীর অনুরোধে", "সময়সূচিতে সমস্যা"] : pending?.kind === "reverse" ? ["উপস্থিতি যাচাই করা হয়েছে", "ভুলভাবে অনুপস্থিত দেখানো হয়েছে"] : ["অনুপস্থিতি যাচাই করা হয়েছে"]}
        open={pending !== null}
        title={
          pending?.kind === 'cancel' ? "Cancel the booking?" :
          pending?.kind === 'reverse' ? "Reverse the no-show?" : "Confirm the no-show?"
        }
        summary={
          pending?.kind === 'cancel' ? (
            <>
              {pending.booking.id} · {name(pending.booking.guestId)} · {dhakaTime(new Date(pending.booking.startsAt).toISOString())}
              <br />Guest full {taka(pending.booking.reservedPaisa)} will get a refund. Cancel as admin only for a verified reason.
            </>
          ) : pending?.kind === 'reverse' ? (
            <>
              {pending.record.bookingId}: penalty deducted {taka(pending.record.penaltyDebitPaisa)} Refund to Listener, remaining due {taka(pending.record.penaltyDuePaisa)} Cancelled. Guest refunded {taka(pending.record.guestRefundPaisa)} will stay.
            </>
          ) : pending ? (
            <>{pending.record.bookingId}: penalty {taka(pending.record.listenerPenaltyPaisa)} will stay.</>
          ) : null
        }
        confirmLabel={pending?.kind === 'cancel' ? "Cancel + full refund" : pending?.kind === 'reverse' ? "Reverse" : "Confirm"}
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
  if (!rows.length) return <EmptyState>No bookings.</EmptyState>;
  return (
    <Card className="overflow-x-auto p-0">
      <table className="w-full min-w-[48rem] text-left text-sm">
        <thead className="border-b border-line text-xs uppercase tracking-wide text-ink-soft">
          <tr>
            <th className="px-4 py-3">Booking</th>
            <th className="px-4 py-3">Time (Dhaka)</th>
            <th className="px-4 py-3">Listener → Guest</th>
            <th className="px-4 py-3">Mode</th>
            <th className="px-4 py-3 text-right">Reserved</th>
            <th className="px-4 py-3">Status</th>
            <th className="px-4 py-3" />
          </tr>
        </thead>
        <tbody>
          {rows.map((b) => (
            <tr key={b.id} className="border-b border-line last:border-0">
              <td className="px-4 py-3 font-semibold">{b.id}</td>
              <td className="px-4 py-3">
                {dhakaTime(new Date(b.startsAt).toISOString())}
                <span className="block text-xs text-ink-soft">{Math.round((b.endsAt - b.startsAt) / 60000)} minutes{b.extensions ? ` · +${b.extensions} extension` : ''}</span>
              </td>
              <td className="px-4 py-3">{name(b.listenerId)} → {name(b.guestId)}</td>
              <td className="px-4 py-3">{b.media === 'video' ? "Audio+Video" : "Audio"}</td>
              <td className="px-4 py-3 text-right tabular-nums">{taka(b.reservedPaisa)}</td>
              <td className="px-4 py-3"><Badge tone={BOOKING_STATUS[b.status].tone}>{BOOKING_STATUS[b.status].label}</Badge></td>
              <td className="px-4 py-3 text-right">
                {canManage && b.status === 'confirmed' && (
                  <Button variant="secondary" onClick={() => onCancel(b)}>Cancelled (refunded)</Button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
