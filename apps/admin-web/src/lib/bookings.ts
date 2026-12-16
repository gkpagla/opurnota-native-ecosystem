'use client';

import { getSupabase, isMissingFunction } from './supabase';

/**
 * Admin side of Booking Slots v1. Shapes mirror the native BookingAdapter admin methods
 * (PR 9: packages/native-ui/src/booking/adapter.ts — adminOverview, adminCancel, adminReviewNoShow)
 * and packages/shared-core/src/booking.ts. Rules: TASKS/booking-slots-v1-decisions.md (approved),
 * BOOKING-OPEN-07 for no-show reversal.
 *
 * The booking server functions do not exist yet (they come with the booking backend on staging).
 * Expected contract, all SECURITY DEFINER, permission-checked, reason required, audit logged:
 *   admin_booking_overview() -> jsonb AdminBookingOverview            (bookings.read)
 *   admin_booking_cancel(p_booking uuid, p_reason text)               (bookings.manage; full refund)
 *   admin_booking_review_no_show(p_booking uuid, p_decision text, p_reason text)   ('confirm' | 'reverse')
 */

export type SlotMode = 'audio' | 'audio_video';
export type SessionMedia = 'audio' | 'video';
export type BookingStatus = 'confirmed' | 'active' | 'completed' | 'cancelled' | 'listener_no_show' | 'both_no_show';
export type ReviewState = 'none' | 'pending' | 'confirmed' | 'reversed';

export interface AvailabilitySlot {
  id: string;
  listenerId: string;
  startsAt: number;
  endsAt: number;
  maxDurationMinutes: number;
  mode: SlotMode;
  cancelled: boolean;
}

export interface Booking {
  id: string;
  slotId: string;
  guestId: string;
  listenerId: string;
  media: SessionMedia;
  startsAt: number;
  endsAt: number;
  customerPaisa: number;
  listenerPaisa: number;
  reservedPaisa: number;
  extensions: number;
  status: BookingStatus;
}

export interface SettlementRecord {
  bookingId: string;
  listenerId: string;
  guestId: string;
  outcome: 'completed' | 'listener_no_show' | 'both_no_show';
  guestChargePaisa: number;
  guestRefundPaisa: number;
  listenerEarningPaisa: number;
  listenerPenaltyPaisa: number;
  platformPaisa: number;
  listenerEndedEarly: boolean;
  penaltyDebitPaisa: number;
  penaltyDuePaisa: number;
  dueRecoveredPaisa: number;
  settledAt: number;
  review: ReviewState;
}

export interface AuditEntry {
  at: number;
  actor: string;
  action: string;
  target: string;
  reason: string;
}

export interface AdminBookingOverview {
  slots: AvailabilitySlot[];
  bookings: Booking[];
  settlements: SettlementRecord[];
  /** Outstanding penalty due per listener (paisa), recovered from future earnings. */
  dues: Record<string, number>;
  /** Early-end count per listener, for review (DECISION-007). */
  earlyEnds: Record<string, number>;
  audit: AuditEntry[];
  /** Optional id -> nickname map so the table can show names. */
  names?: Record<string, string>;
}

export type Result<T> = { state: 'ok'; data: T } | { state: 'missing' } | { state: 'error'; message: string };

export interface AdminBookingSource {
  readonly kind: 'live' | 'demo';
  overview(): Promise<Result<AdminBookingOverview>>;
  cancel(bookingId: string, reason: string): Promise<Result<null>>;
  reviewNoShow(bookingId: string, decision: 'confirm' | 'reverse', reason: string): Promise<Result<null>>;
}

/** Bookings that still hold listener time (same as shared-core holdsTime). */
export const holdsTime = (b: Pick<Booking, 'status'>) => b.status === 'confirmed' || b.status === 'active';

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<Result<T>> {
  const { data, error } = await getSupabase().rpc(fn, args);
  if (isMissingFunction(error)) return { state: 'missing' };
  if (error) return { state: 'error', message: error.message };
  return { state: 'ok', data: data as T };
}

export const liveBookingSource: AdminBookingSource = {
  kind: 'live',
  overview: () => rpc<AdminBookingOverview>('admin_booking_overview'),
  cancel: (bookingId, reason) => rpc<null>('admin_booking_cancel', { p_booking: bookingId, p_reason: reason }),
  reviewNoShow: (bookingId, decision, reason) =>
    rpc<null>('admin_booking_review_no_show', { p_booking: bookingId, p_decision: decision, p_reason: reason }),
};

const MIN = 60_000;

/**
 * Sandbox-only demo data, kept in this browser tab. Follows the same rules as the native mock:
 * admin cancel = full refund; no-show reverse = penalty returned, unpaid due cancelled, guest refund stays.
 * Nothing is saved anywhere and no money moves.
 */
export function createDemoBookingSource(now = Date.now()): AdminBookingSource {
  const at = (minutes: number) => Math.round((now + minutes * MIN) / (5 * MIN)) * 5 * MIN;
  const names: Record<string, string> = {
    'L-1': 'Nodi (demo)', 'L-2': 'Akash (demo)', 'L-3': 'Mitu (demo)',
    'G-1': 'Guest Rahim (demo)', 'G-2': 'Guest Sumi (demo)', 'G-3': 'Guest Tanvir (demo)',
  };
  const slots: AvailabilitySlot[] = [
    { id: 'S-1', listenerId: 'L-1', startsAt: at(60), endsAt: at(240), maxDurationMinutes: 60, mode: 'audio_video', cancelled: false },
    { id: 'S-2', listenerId: 'L-2', startsAt: at(-180), endsAt: at(-60), maxDurationMinutes: 30, mode: 'audio', cancelled: false },
    { id: 'S-3', listenerId: 'L-3', startsAt: at(-300), endsAt: at(-200), maxDurationMinutes: 45, mode: 'audio', cancelled: false },
  ];
  let bookings: Booking[] = [
    { id: 'B-101', slotId: 'S-1', guestId: 'G-1', listenerId: 'L-1', media: 'video', startsAt: at(90), endsAt: at(120), customerPaisa: 1000, listenerPaisa: 600, reservedPaisa: 30000, extensions: 0, status: 'confirmed' },
    { id: 'B-102', slotId: 'S-1', guestId: 'G-2', listenerId: 'L-1', media: 'audio', startsAt: at(150), endsAt: at(165), customerPaisa: 500, listenerPaisa: 300, reservedPaisa: 7500, extensions: 0, status: 'confirmed' },
    { id: 'B-103', slotId: 'S-2', guestId: 'G-3', listenerId: 'L-2', media: 'audio', startsAt: at(-150), endsAt: at(-130), customerPaisa: 500, listenerPaisa: 300, reservedPaisa: 10000, extensions: 0, status: 'listener_no_show' },
    { id: 'B-104', slotId: 'S-3', guestId: 'G-1', listenerId: 'L-3', media: 'audio', startsAt: at(-290), endsAt: at(-270), customerPaisa: 500, listenerPaisa: 300, reservedPaisa: 10000, extensions: 0, status: 'completed' },
  ];
  let settlements: SettlementRecord[] = [
    { bookingId: 'B-103', listenerId: 'L-2', guestId: 'G-3', outcome: 'listener_no_show', guestChargePaisa: 0, guestRefundPaisa: 10000, listenerEarningPaisa: 0, listenerPenaltyPaisa: 1000, platformPaisa: 1000, listenerEndedEarly: false, penaltyDebitPaisa: 400, penaltyDuePaisa: 600, dueRecoveredPaisa: 0, settledAt: at(-125), review: 'pending' },
    { bookingId: 'B-104', listenerId: 'L-3', guestId: 'G-1', outcome: 'completed', guestChargePaisa: 10000, guestRefundPaisa: 0, listenerEarningPaisa: 4500, listenerPenaltyPaisa: 0, platformPaisa: 5500, listenerEndedEarly: true, penaltyDebitPaisa: 0, penaltyDuePaisa: 0, dueRecoveredPaisa: 0, settledAt: at(-265), review: 'none' },
  ];
  const dues: Record<string, number> = { 'L-2': 600 };
  const earlyEnds: Record<string, number> = { 'L-3': 1 };
  let audit: AuditEntry[] = [
    { at: at(-125), actor: 'system', action: 'booking.settle.listener_no_show', target: 'B-103', reason: 'refund 10000, earning 0, penalty 1000' },
  ];
  const log = (action: string, target: string, reason: string) => {
    audit = [{ at: Date.now(), actor: 'demo-admin', action, target, reason }, ...audit];
  };
  const fail = (message: string): Result<null> => ({ state: 'error', message });

  return {
    kind: 'demo',
    async overview() {
      return { state: 'ok', data: { slots: [...slots], bookings: [...bookings], settlements: [...settlements], dues: { ...dues }, earlyEnds: { ...earlyEnds }, audit: [...audit], names } };
    },
    async cancel(bookingId, reason) {
      if (!reason.trim()) return fail('Reason required');
      const b = bookings.find((x) => x.id === bookingId);
      if (!b || !holdsTime(b)) return fail('Booking cannot be cancelled');
      bookings = bookings.map((x) => (x.id === bookingId ? { ...x, status: 'cancelled' } : x));
      log('booking.admin_cancel', bookingId, `${reason} · full refund ${b.reservedPaisa}`);
      return { state: 'ok', data: null };
    },
    async reviewNoShow(bookingId, decision, reason) {
      if (!reason.trim()) return fail('Reason required');
      const rec = settlements.find((x) => x.bookingId === bookingId && x.review === 'pending');
      if (!rec) return fail('No pending no-show');
      if (decision === 'reverse') dues[rec.listenerId] = Math.max(0, (dues[rec.listenerId] ?? 0) - rec.penaltyDuePaisa);
      settlements = settlements.map((x) => (x === rec ? { ...x, review: decision === 'confirm' ? 'confirmed' : 'reversed' } : x));
      log(`booking.no_show_${decision}`, bookingId, reason);
      return { state: 'ok', data: null };
    },
  };
}

export function bookingErrorText(message: string): string {
  if (message.includes('Reason required')) return 'A reason is required.';
  if (message.includes('cannot be cancelled')) return 'This booking can no longer be cancelled (started/ended).';
  if (message.includes('No pending no-show')) return 'No pending no-show to review. Refresh.';
  if (message.includes('Permission')) return 'You do not have permission for this action.';
  return 'Not saved. Please try again.';
}

export const BOOKING_STATUS: Record<BookingStatus, { label: string; tone: 'ok' | 'warn' | 'danger' | 'neutral' | 'primary' }> = {
  confirmed: { label: 'Confirmed', tone: 'primary' },
  active: { label: 'Cholche', tone: 'ok' },
  completed: { label: 'Shesh', tone: 'neutral' },
  cancelled: { label: 'Batil', tone: 'neutral' },
  listener_no_show: { label: 'Listener no-show', tone: 'danger' },
  both_no_show: { label: 'Neither showed up', tone: 'warn' },
};
