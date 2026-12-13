/**
 * Booking Slots v1: pure rules shared by the Guest app, Listener app and Admin.
 *
 * Source: GK's Booking Slots spec (2026-12-13), plan section 4.1. Where it differs from the
 * older platform rules, this spec wins.
 *
 * Every amount is integer paisa (100 paisa = ৳1). Every time is epoch milliseconds.
 * This file has no imports so Node tests can load it directly.
 *
 * Nothing here moves money. A future server function (additive, owner-approved) must apply
 * the same arithmetic and stay the authority. The live wallet, finish_call and top-up are untouched.
 */

export const BOOKING_RULES = Object.freeze({
  /** Shortest booking a guest can make. */
  minBookingMinutes: 10,
  /** Gap kept free between two bookings of the same listener. */
  bufferSeconds: 60,
  /** The ending warning shows this long before the booked end. */
  endingWarningSeconds: 120,
  /** One extension adds this many minutes. */
  extensionMinutes: 10,
  /** Listener absent this long after the start = listener no-show. */
  listenerNoShowSeconds: 300,
  /** Listener no-show penalty, percent of the booking price. */
  noShowPenaltyPercent: 10,
  /** Guest and listener can open the session this long before the start. */
  joinEarlySeconds: 120,
  /** In-app reminders before the start, in seconds. */
  reminderOffsetsSeconds: [30 * 60, 5 * 60] as readonly number[],
  /** Bookable start times are on this grid. */
  startStepMinutes: 5,
});

const MINUTE = 60_000;
const SECOND = 1_000;

export type SlotMode = 'audio' | 'audio_video';
export type SessionMedia = 'audio' | 'video';
export type SlotStatus = 'available' | 'booked' | 'active' | 'completed' | 'cancelled';
export type BookingStatus = 'confirmed' | 'active' | 'completed' | 'cancelled' | 'listener_no_show';

/** Admin-configured per-minute rates for booked sessions. */
export interface BookingRate {
  readonly media: SessionMedia;
  /** What the guest pays per booked minute. */
  readonly customerPaisa: number;
  /** What the listener earns per connected minute. */
  readonly listenerPaisa: number;
}

export interface AvailabilitySlot {
  readonly id: string;
  readonly listenerId: string;
  readonly startsAt: number;
  readonly endsAt: number;
  /** Longest single booking allowed inside this slot. */
  readonly maxDurationMinutes: number;
  readonly mode: SlotMode;
  /** Only 'cancelled' is stored. The other statuses come from slotStatus(). */
  readonly cancelled: boolean;
}

export interface Booking {
  readonly id: string;
  readonly slotId: string;
  readonly guestId: string;
  readonly listenerId: string;
  readonly media: SessionMedia;
  readonly startsAt: number;
  /** Includes any extensions. */
  readonly endsAt: number;
  /** Guest rate frozen at booking time. */
  readonly customerPaisa: number;
  /** Listener rate frozen at booking time. */
  readonly listenerPaisa: number;
  /** Total reserved from the guest wallet, including extensions. */
  readonly reservedPaisa: number;
  readonly extensions: number;
  readonly status: BookingStatus;
}

export type Check = { ok: true } | { ok: false; reason: string };

const ok: Check = { ok: true };
const fail = (reason: string): Check => ({ ok: false, reason });

function int(value: number, name: string) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(`Invalid ${name}`);
  return value;
}

/** Bookings that still hold listener time. */
export function holdsTime(b: Pick<Booking, 'status'>) {
  return b.status === 'confirmed' || b.status === 'active';
}

/** True when [aStart, aEnd) and [bStart, bEnd) are closer than the buffer. */
export function clashes(aStart: number, aEnd: number, bStart: number, bEnd: number, bufferMs = BOOKING_RULES.bufferSeconds * SECOND) {
  return aStart < bEnd + bufferMs && bStart < aEnd + bufferMs;
}

export function modeAllows(mode: SlotMode, media: SessionMedia) {
  return media === 'audio' || mode === 'audio_video';
}

export function bookingPricePaisa(minutes: number, customerPaisa: number) {
  return int(minutes, 'minutes') * int(customerPaisa, 'customerPaisa');
}

// ---------------------------------------------------------------- listener slots

export interface SlotInput {
  readonly startsAt: number;
  readonly endsAt: number;
  readonly maxDurationMinutes: number;
  readonly mode: SlotMode;
}

/** Validate a new or edited slot against the listener's other slots and bookings. */
export function validateSlot(input: SlotInput, ctx: {
  now: number;
  otherSlots: readonly AvailabilitySlot[];
  /** Bookings inside the slot being edited (empty for a new slot). */
  bookingsInSlot?: readonly Booking[];
}): Check {
  const { startsAt, endsAt, maxDurationMinutes } = input;
  if (!Number.isFinite(startsAt) || !Number.isFinite(endsAt)) return fail('তারিখ ও সময় সঠিকভাবে দিন।');
  if (startsAt < ctx.now) return fail('অতীতের সময়ে স্লট দেওয়া যাবে না।');
  if (endsAt <= startsAt) return fail('শেষের সময় শুরুর পরে হতে হবে।');
  const lengthMin = (endsAt - startsAt) / MINUTE;
  if (lengthMin < BOOKING_RULES.minBookingMinutes) return fail('স্লট কমপক্ষে ১০ মিনিটের হতে হবে।');
  if (lengthMin > 24 * 60) return fail('একটি স্লট সর্বোচ্চ ২৪ ঘণ্টার হতে পারে।');
  if (!Number.isInteger(maxDurationMinutes) || maxDurationMinutes < BOOKING_RULES.minBookingMinutes) {
    return fail('সর্বোচ্চ সময় কমপক্ষে ১০ মিনিট হতে হবে।');
  }
  if (maxDurationMinutes > lengthMin) return fail('সর্বোচ্চ সময় স্লটের দৈর্ঘ্যের বেশি হতে পারে না।');
  for (const other of ctx.otherSlots) {
    if (!other.cancelled && other.endsAt > ctx.now && startsAt < other.endsAt && other.startsAt < endsAt) {
      return fail('এই সময়ে আপনার আরেকটি স্লট আছে।');
    }
  }
  for (const b of ctx.bookingsInSlot ?? []) {
    if (!holdsTime(b)) continue;
    if (b.startsAt < startsAt || b.endsAt > endsAt) return fail('বুক করা সময় স্লটের বাইরে যাবে, তাই এভাবে বদলানো যাবে না।');
    if (b.media === 'video' && input.mode === 'audio') return fail('ভিডিও বুকিং আছে, তাই শুধু অডিও করা যাবে না।');
  }
  return ok;
}

/** A listener can delete or cancel a slot only when nobody has booked it. */
export function canRemoveSlot(bookingsInSlot: readonly Booking[]): Check {
  return bookingsInSlot.some(holdsTime) ? fail('এই স্লটে বুকিং আছে। অ্যাডমিনের মাধ্যমে বাতিল করতে হবে।') : ok;
}

/** Display status of a slot. */
export function slotStatus(slot: AvailabilitySlot, bookingsInSlot: readonly Booking[], now: number): SlotStatus {
  if (slot.cancelled) return 'cancelled';
  if (bookingsInSlot.some((b) => b.status === 'active' || (b.status === 'confirmed' && b.startsAt <= now && now < b.endsAt))) return 'active';
  if (now >= slot.endsAt) return 'completed';
  if (freeWindows(slot, bookingsInSlot, now).length > 0) return 'available';
  return bookingsInSlot.some(holdsTime) ? 'booked' : 'completed';
}

/** Bookable gaps inside a slot (buffer already removed), each at least the minimum booking. */
export function freeWindows(slot: AvailabilitySlot, bookingsInSlot: readonly Booking[], now: number) {
  const buffer = BOOKING_RULES.bufferSeconds * SECOND;
  const minLen = BOOKING_RULES.minBookingMinutes * MINUTE;
  const step = BOOKING_RULES.startStepMinutes * MINUTE;
  const taken = bookingsInSlot.filter(holdsTime).map((b) => [b.startsAt - buffer, b.endsAt + buffer] as const)
    .sort((a, b) => a[0] - b[0]);
  const out: { startsAt: number; endsAt: number }[] = [];
  let cursor = Math.max(slot.startsAt, Math.ceil(now / step) * step);
  for (const [s, e] of [...taken, [slot.endsAt, slot.endsAt] as const]) {
    const end = Math.min(s, slot.endsAt);
    if (end - cursor >= minLen) out.push({ startsAt: cursor, endsAt: end });
    cursor = Math.max(cursor, Math.ceil(e / step) * step);
  }
  return out;
}

// ---------------------------------------------------------------- guest booking

export interface BookingRequest {
  readonly startsAt: number;
  readonly minutes: number;
  readonly media: SessionMedia;
}

/** Validate a guest booking. On success returns the price to reserve from the wallet. */
export function validateBooking(req: BookingRequest, ctx: {
  now: number;
  slot: AvailabilitySlot;
  /** All bookings of this listener that still hold time. */
  listenerBookings: readonly Booking[];
  /** All bookings of this guest that still hold time. */
  guestBookings: readonly Booking[];
  rate: BookingRate | undefined;
  balancePaisa: number;
}): { ok: true; pricePaisa: number; endsAt: number } | { ok: false; reason: string } {
  const { slot } = ctx;
  if (!Number.isInteger(req.minutes) || req.minutes < BOOKING_RULES.minBookingMinutes) return { ok: false, reason: 'কমপক্ষে ১০ মিনিট বুক করতে হবে।' };
  if (req.minutes > slot.maxDurationMinutes) return { ok: false, reason: `এই স্লটে সর্বোচ্চ ${slot.maxDurationMinutes} মিনিট বুক করা যায়।` };
  if (slot.cancelled) return { ok: false, reason: 'স্লটটি বাতিল হয়েছে।' };
  if (!modeAllows(slot.mode, req.media)) return { ok: false, reason: 'এই স্লটে শুধু অডিও সেশন হয়।' };
  if (!ctx.rate || ctx.rate.media !== req.media) return { ok: false, reason: 'রেট পাওয়া যায়নি।' };
  if (req.startsAt < ctx.now + MINUTE) return { ok: false, reason: 'শুরুর সময় অন্তত ১ মিনিট পরে হতে হবে।' };
  const endsAt = req.startsAt + req.minutes * MINUTE;
  if (req.startsAt < slot.startsAt || endsAt > slot.endsAt) return { ok: false, reason: 'সময়টি শ্রোতার ফ্রি সময়ের বাইরে।' };
  for (const b of ctx.listenerBookings) {
    if (holdsTime(b) && clashes(req.startsAt, endsAt, b.startsAt, b.endsAt)) return { ok: false, reason: 'এই সময়ে শ্রোতার আরেকটি বুকিং আছে।' };
  }
  for (const b of ctx.guestBookings) {
    if (holdsTime(b) && clashes(req.startsAt, endsAt, b.startsAt, b.endsAt, 0)) return { ok: false, reason: 'এই সময়ে আপনার আরেকটি বুকিং আছে।' };
  }
  const pricePaisa = bookingPricePaisa(req.minutes, ctx.rate.customerPaisa);
  if (ctx.balancePaisa < pricePaisa) return { ok: false, reason: 'ব্যালেন্স যথেষ্ট নয়। আগে টাকা যোগ করুন।' };
  return { ok: true, pricePaisa, endsAt };
}

/**
 * The extension offer. Shown only in the last 2 minutes, only when the extra 10 minutes
 * (plus the buffer) stay inside the listener's slot and do not touch any other confirmed booking.
 */
export function extensionOffer(booking: Booking, ctx: {
  now: number;
  slot: AvailabilitySlot;
  listenerBookings: readonly Booking[];
  balancePaisa: number;
}): { ok: true; newEndsAt: number; pricePaisa: number } | { ok: false; reason: string } {
  if (booking.status !== 'active' && booking.status !== 'confirmed') return { ok: false, reason: 'সেশন চলছে না।' };
  const left = booking.endsAt - ctx.now;
  if (left <= 0 || left > BOOKING_RULES.endingWarningSeconds * SECOND) return { ok: false, reason: 'শেষের ২ মিনিট আগে সময় বাড়ানো যায়।' };
  const newEndsAt = booking.endsAt + BOOKING_RULES.extensionMinutes * MINUTE;
  if (ctx.slot.cancelled || newEndsAt > ctx.slot.endsAt) return { ok: false, reason: 'শ্রোতার ফ্রি সময় শেষ।' };
  for (const b of ctx.listenerBookings) {
    if (b.id !== booking.id && holdsTime(b) && clashes(booking.endsAt, newEndsAt, b.startsAt, b.endsAt)) {
      return { ok: false, reason: 'শ্রোতার পরের বুকিং আছে।' };
    }
  }
  const pricePaisa = bookingPricePaisa(BOOKING_RULES.extensionMinutes, booking.customerPaisa);
  if (ctx.balancePaisa < pricePaisa) return { ok: false, reason: 'ব্যালেন্স যথেষ্ট নয়।' };
  return { ok: true, newEndsAt, pricePaisa };
}

// ---------------------------------------------------------------- session timeline

export type SessionPhase = 'upcoming' | 'joinable' | 'live' | 'ending_soon' | 'ended';

export function sessionPhase(b: Pick<Booking, 'startsAt' | 'endsAt'>, now: number): SessionPhase {
  if (now >= b.endsAt) return 'ended';
  if (now >= b.endsAt - BOOKING_RULES.endingWarningSeconds * SECOND) return 'ending_soon';
  if (now >= b.startsAt) return 'live';
  if (now >= b.startsAt - BOOKING_RULES.joinEarlySeconds * SECOND) return 'joinable';
  return 'upcoming';
}

/** The reminder (seconds before start) due now, if any, given the ones already shown. */
export function dueReminder(b: Pick<Booking, 'startsAt'>, now: number, shown: readonly number[]) {
  const before = (b.startsAt - now) / SECOND;
  if (before <= 0) return null;
  const due = BOOKING_RULES.reminderOffsetsSeconds.filter((o) => before <= o && !shown.includes(o));
  return due.length ? Math.min(...due) : null;
}

/** Seconds of media inside the booked window. Time outside the window never counts. */
export function connectedSecondsInWindow(b: Pick<Booking, 'startsAt' | 'endsAt'>, intervals: readonly { from: number; to: number }[]) {
  let ms = 0;
  for (const { from, to } of intervals) {
    const s = Math.max(from, b.startsAt);
    const e = Math.min(to, b.endsAt);
    if (e > s) ms += e - s;
  }
  return Math.floor(ms / SECOND);
}

// ---------------------------------------------------------------- settlement

export type SessionEndCause =
  /** Booked time ran out, or the guest left early. Guest-caused unused time is not refunded. */
  | 'time_up_or_guest'
  /** The listener left early, or a system / technical failure ended it. Unused time is refunded. */
  | 'listener_or_system';

export interface SettlementFacts {
  readonly booking: Pick<Booking, 'startsAt' | 'endsAt' | 'reservedPaisa' | 'listenerPaisa'>;
  /** First time the guest joined, or null if never. */
  readonly guestJoinedAt: number | null;
  /** First time the listener joined, or null if never. */
  readonly listenerJoinedAt: number | null;
  /** When the session ended (null = it ran to endsAt). */
  readonly endedAt: number | null;
  readonly endCause: SessionEndCause;
  /** Connected seconds inside the booked window (connectedSecondsInWindow). */
  readonly connectedSeconds: number;
}

export interface BookingSettlement {
  readonly outcome: 'completed' | 'listener_no_show';
  /** Kept from the reservation. */
  readonly guestChargePaisa: number;
  /** Returned to the guest. */
  readonly guestRefundPaisa: number;
  /** Listener-caused late seconds that were refunded. */
  readonly listenerLateSeconds: number;
  /** Unused seconds refunded because the listener or the system ended early. */
  readonly refundedEarlyEndSeconds: number;
  /** Paid by actual connected seconds, same rounding as the live cash_close. */
  readonly listenerEarningPaisa: number;
  readonly listenerPenaltyPaisa: number;
  readonly platformPaisa: number;
}

/** Live parity: ((seconds × per-minute rate) + 30) / 60, whole paisa. */
export function earningForSeconds(seconds: number, listenerPaisa: number) {
  return Math.floor((int(seconds, 'seconds') * int(listenerPaisa, 'listenerPaisa') + 30) / 60);
}

export function noShowPenaltyPaisa(pricePaisa: number) {
  return Math.floor((int(pricePaisa, 'pricePaisa') * BOOKING_RULES.noShowPenaltyPercent + 50) / 100);
}

/**
 * Who pays what after a booked session.
 * - Listener absent 5 minutes after the start: guest gets everything back, listener 10% penalty.
 * - Listener late (after the guest was already waiting): that late part is refunded, pro rata.
 * - Guest late, no-show or early leave: no refund for that time.
 * - Listener or system ended early: the unused part is refunded, pro rata.
 * Pro-rata refunds round up to the guest's favour; the refund never exceeds the reservation.
 */
export function settleBooking(f: SettlementFacts): BookingSettlement {
  const { booking } = f;
  const reserved = int(booking.reservedPaisa, 'reservedPaisa');
  const total = (booking.endsAt - booking.startsAt) / SECOND;
  if (!(total > 0)) throw new Error('Invalid booking window');
  const deadline = booking.startsAt + BOOKING_RULES.listenerNoShowSeconds * SECOND;

  if (f.listenerJoinedAt === null || f.listenerJoinedAt >= deadline) {
    const penalty = noShowPenaltyPaisa(reserved);
    return {
      outcome: 'listener_no_show', guestChargePaisa: 0, guestRefundPaisa: reserved, listenerLateSeconds: 0,
      refundedEarlyEndSeconds: 0, listenerEarningPaisa: 0, listenerPenaltyPaisa: penalty, platformPaisa: 0,
    };
  }

  const waitingFrom = Math.max(booking.startsAt, f.guestJoinedAt ?? Infinity);
  const lateSeconds = Math.max(0, Math.floor((f.listenerJoinedAt - waitingFrom) / SECOND));

  const end = Math.min(f.endedAt ?? booking.endsAt, booking.endsAt);
  const earlySeconds = f.endCause === 'listener_or_system' ? Math.max(0, Math.floor((booking.endsAt - end) / SECOND)) : 0;

  const refundSeconds = Math.min(total, lateSeconds + earlySeconds);
  const refund = Math.min(reserved, Math.ceil((reserved * refundSeconds) / total));
  const charge = reserved - refund;
  const earning = Math.min(charge, earningForSeconds(Math.min(f.connectedSeconds, total), booking.listenerPaisa));
  return {
    outcome: 'completed', guestChargePaisa: charge, guestRefundPaisa: refund, listenerLateSeconds: lateSeconds,
    refundedEarlyEndSeconds: earlySeconds, listenerEarningPaisa: earning, listenerPenaltyPaisa: 0,
    platformPaisa: charge - earning,
  };
}

// ---------------------------------------------------------------- penalty due

/** Take a penalty from the listener balance; what is missing becomes due. */
export function applyPenalty(balancePaisa: number, penaltyPaisa: number) {
  const debit = Math.min(int(balancePaisa, 'balancePaisa'), int(penaltyPaisa, 'penaltyPaisa'));
  return { debitPaisa: debit, duePaisa: penaltyPaisa - debit };
}

/** Recover outstanding due from a new earning before it reaches the listener. */
export function recoverDue(earningPaisa: number, duePaisa: number) {
  const recovered = Math.min(int(earningPaisa, 'earningPaisa'), int(duePaisa, 'duePaisa'));
  return { recoveredPaisa: recovered, netEarningPaisa: earningPaisa - recovered, remainingDuePaisa: duePaisa - recovered };
}

// ---------------------------------------------------------------- guest browse filter

export interface SlotFilter {
  /** YYYY-MM-DD in Asia/Dhaka. */
  readonly date?: string;
  /** Hour range in Dhaka time, inclusive start, exclusive end. */
  readonly fromHour?: number;
  readonly toHour?: number;
  readonly media?: SessionMedia;
  readonly maxRatePaisa?: number;
}

const DHAKA_OFFSET_MS = 6 * 60 * MINUTE;

export function dhakaDay(ms: number) {
  return new Date(ms + DHAKA_OFFSET_MS).toISOString().slice(0, 10);
}

export function dhakaHour(ms: number) {
  return new Date(ms + DHAKA_OFFSET_MS).getUTCHours();
}

/** Epoch ms for a Dhaka date (YYYY-MM-DD) and "HH:MM". Null when the input is not valid. */
export function dhakaTimeToMs(date: string, hhmm: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const t = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m || !t) return null;
  const h = Number(t[1]);
  const min = Number(t[2]);
  if (h > 23 || min > 59) return null;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), h, min) - DHAKA_OFFSET_MS;
}

export function slotMatches(slot: AvailabilitySlot, free: readonly { startsAt: number; endsAt: number }[], rates: readonly BookingRate[], f: SlotFilter) {
  if (free.length === 0) return false;
  if (f.media && !modeAllows(slot.mode, f.media)) return false;
  if (f.maxRatePaisa !== undefined) {
    const media = f.media ?? 'audio';
    const rate = rates.find((r) => r.media === media);
    if (!rate || rate.customerPaisa > f.maxRatePaisa) return false;
  }
  return free.some((w) => {
    if (f.date && dhakaDay(w.startsAt) !== f.date && dhakaDay(w.endsAt - 1) !== f.date) return false;
    if (f.fromHour !== undefined || f.toHour !== undefined) {
      const from = f.fromHour ?? 0;
      const to = f.toHour ?? 24;
      const h = dhakaHour(w.startsAt);
      const hEnd = dhakaHour(w.endsAt - 1);
      return h < to && hEnd >= from;
    }
    return true;
  });
}
