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
  { id: 'upcoming', label: 'Shamne' },
  { id: 'noshow', label: 'No-show review' },
  { id: 'dues', label: 'Penalty & due' },
  { id: 'history', label: 'Shob booking' },
  { id: 'audit', label: 'Booking log' },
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
      setError(result.state === 'missing' ? 'Booking server ekhono nei.' : bookingErrorText(result.message));
      return;
    }
    setMessage(
      pending.kind === 'cancel'
        ? 'Booking batil hoyeche. Guest pura taka ferot pabe. Audit log-e lekha hoyeche.'
        : pending.kind === 'reverse'
          ? 'No-show reverse hoyeche: penalty ferot, baki due batil, guest refund thakche.'
          : 'No-show confirm hoyeche.',
    );
    setPending(null);
    await load();
  }

  const demo = source.kind === 'demo';

  return (
    <>
      <PageHeader
        title="Bookings"
        description="Booked session, admin cancel (full refund), listener no-show review, penalty ar due. Shob action-e karon lage ar audit log-e jay."
        actions={demo ? <Badge tone="warn">DEMO data</Badge> : undefined}
      />
      <div className="grid gap-4">
        {state === 'missing' && (
          <Notice tone="warn" title="Booking server ekhono deploy hoy nai">
            Booking Slots-er server function (admin_booking_overview, admin_booking_cancel, admin_booking_review_no_show) staging-e ashle ei page live data dekhabe.
            {adminEnvironment !== 'production' && (
              <div className="mt-2">
                <Button variant="secondary" onClick={() => setSource(createDemoBookingSource())}>Demo data diye dekhun</Button>
              </div>
            )}
          </Notice>
        )}
        {demo && <Notice tone="warn">Demo mode: shudhu ei browser tab-e. Kichu save hoy na, kono taka nore na.</Notice>}
        {state === 'error' && <Notice tone="danger">Booking data load kora jayni. Refresh korun.</Notice>}
        {message && <Notice tone="ok">{message}</Notice>}
        {!canManage && state === 'ok' && <Notice>Apnar shudhu dekhar permission ache. Cancel ar no-show review Owner ba Operations role-er kaj.</Notice>}

        {state === 'ok' && data && (
          <>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <Stat label="Shamner booking" value={lists.upcoming.length} />
              <Stat label="No-show review baki" value={lists.pendingReview.length} />
              <Stat label="Listener due (mot)" value={taka(lists.dues.reduce((sum, [, p]) => sum + p, 0))} hint="Future earning theke kete newa hobe" />
              <Stat label="Early end (listener)" value={lists.earlyEnds.reduce((sum, [, n]) => sum + n, 0)} hint="Review-er jonno, auto penalty nei" />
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
                  Listener 5 minit-er moddhe na ashle no-show: guest pura refund, listener-er 10% penalty (platform revenue). Reverse korle penalty ferot jay, baki due batil hoy, guest refund thake (BOOKING-OPEN-07).
                </p>
                {lists.noShows.length === 0 ? (
                  <EmptyState>Kono no-show nei.</EmptyState>
                ) : (
                  lists.noShows.map((s) => (
                    <div key={s.bookingId} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line p-3">
                      <div className="text-sm">
                        <p className="font-semibold">
                          {s.bookingId} · {name(s.listenerId)} → {name(s.guestId)}
                        </p>
                        <p className="text-ink-soft">
                          {s.outcome === 'both_no_show' ? 'Dujonei ashe nai' : 'Listener no-show'} · {dhakaTime(new Date(s.settledAt).toISOString())}
                        </p>
                        <p className="mt-1 tabular-nums">
                          Guest refund {taka(s.guestRefundPaisa)} · Penalty {taka(s.listenerPenaltyPaisa)} (kata {taka(s.penaltyDebitPaisa)}, due {taka(s.penaltyDuePaisa)})
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge tone={s.review === 'pending' ? 'warn' : s.review === 'reversed' ? 'primary' : 'neutral'}>
                          {s.review === 'pending' ? 'Review baki' : s.review === 'reversed' ? 'Reversed' : s.review === 'confirmed' ? 'Confirmed' : '—'}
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
                  <h2 className="mb-3 text-sm font-bold">Listener due (penalty baki)</h2>
                  {lists.dues.length === 0 ? (
                    <EmptyState>Kono due nei.</EmptyState>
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
                  <p className="mt-3 text-xs text-ink-soft">Due listener-er porer shob earning theke auto kata hoy (DECISION-002).</p>
                </Card>
                <Card>
                  <h2 className="mb-3 text-sm font-bold">Early end (listener age shesh koreche)</h2>
                  {lists.earlyEnds.length === 0 ? (
                    <EmptyState>Kono early end nei.</EmptyState>
                  ) : (
                    <ul className="grid gap-2 text-sm">
                      {lists.earlyEnds.map(([id, n]) => (
                        <li key={id} className="flex justify-between rounded-xl bg-surface-2 px-3 py-2">
                          <span>{name(id)}</span>
                          <span className="font-semibold tabular-nums">{n} bar</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="mt-3 text-xs text-ink-soft">Barbar hole account review korun (Users page theke suspend).</p>
                </Card>
              </div>
            )}

            {tab === 'audit' && (
              <Card>
                {data.audit.length === 0 ? (
                  <EmptyState>Kono entry nei.</EmptyState>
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
        {state === 'loading' && <p role="status" className="text-sm text-ink-soft">Load hocche…</p>}
      </div>

      <ReasonDialog
        open={pending !== null}
        title={
          pending?.kind === 'cancel' ? 'Booking batil korben?' :
          pending?.kind === 'reverse' ? 'No-show reverse korben?' : 'No-show confirm korben?'
        }
        summary={
          pending?.kind === 'cancel' ? (
            <>
              {pending.booking.id} · {name(pending.booking.guestId)} · {dhakaTime(new Date(pending.booking.startsAt).toISOString())}
              <br />Guest pura {taka(pending.booking.reservedPaisa)} ferot pabe. Shudhu verified karone admin cancel korun.
            </>
          ) : pending?.kind === 'reverse' ? (
            <>
              {pending.record.bookingId}: kata penalty {taka(pending.record.penaltyDebitPaisa)} listener-ke ferot, baki due {taka(pending.record.penaltyDuePaisa)} batil. Guest refund {taka(pending.record.guestRefundPaisa)} thakbe.
            </>
          ) : pending ? (
            <>{pending.record.bookingId}: penalty {taka(pending.record.listenerPenaltyPaisa)} thakbe.</>
          ) : null
        }
        confirmLabel={pending?.kind === 'cancel' ? 'Batil + full refund' : pending?.kind === 'reverse' ? 'Reverse' : 'Confirm'}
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
  if (!rows.length) return <EmptyState>Kono booking nei.</EmptyState>;
  return (
    <Card className="overflow-x-auto p-0">
      <table className="w-full min-w-[48rem] text-left text-sm">
        <thead className="border-b border-line text-xs uppercase tracking-wide text-ink-soft">
          <tr>
            <th className="px-4 py-3">Booking</th>
            <th className="px-4 py-3">Shomoy (Dhaka)</th>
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
                <span className="block text-xs text-ink-soft">{Math.round((b.endsAt - b.startsAt) / 60000)} minit{b.extensions ? ` · +${b.extensions} extension` : ''}</span>
              </td>
              <td className="px-4 py-3">{name(b.listenerId)} → {name(b.guestId)}</td>
              <td className="px-4 py-3">{b.media === 'video' ? 'Audio+Video' : 'Audio'}</td>
              <td className="px-4 py-3 text-right tabular-nums">{taka(b.reservedPaisa)}</td>
              <td className="px-4 py-3"><Badge tone={BOOKING_STATUS[b.status].tone}>{BOOKING_STATUS[b.status].label}</Badge></td>
              <td className="px-4 py-3 text-right">
                {canManage && b.status === 'confirmed' && (
                  <Button variant="secondary" onClick={() => onCancel(b)}>Batil (refund)</Button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
