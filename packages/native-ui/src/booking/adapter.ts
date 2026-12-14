import {
  BOOKING_RULES, applyPenalty, canRemoveSlot, extensionOffer, holdsTime, recoverDue, settleBooking, validateBooking, validateSlot,
  type AvailabilitySlot, type Booking, type BookingRate, type BookingRequest, type BookingSettlement, type SessionEndCause, type SlotInput,
} from '@opurnota/shared-core';

/**
 * Booking Slots data access. The screens only talk to this interface.
 *
 * Today only the mock exists: data lives in memory on the phone and no real money moves.
 * When staging Supabase access is approved, a `live` adapter will call new, additive
 * booking functions (separate tables, never the live wallet, finish_call or top-up),
 * and the server will re-check every rule from @opurnota/shared-core.
 */
export interface BookingAdapter {
  readonly kind: 'mock' | 'live';
  getRates(): Promise<BookingRate[]>;
  /** Balance the booking reservation is taken from (mock: a demo balance, not the live wallet). */
  getBalance(userId: string): Promise<number>;
  listListeners(): Promise<{ id: string; nickname: string }[]>;
  listSlots(listenerId?: string): Promise<AvailabilitySlot[]>;
  listBookings(filter: { guestId?: string; listenerId?: string }): Promise<Booking[]>;
  saveSlot(listenerId: string, input: SlotInput, id?: string): Promise<AvailabilitySlot>;
  removeSlot(listenerId: string, id: string): Promise<void>;
  book(guestId: string, slotId: string, req: BookingRequest): Promise<Booking>;
  extend(guestId: string, bookingId: string): Promise<Booking>;
  markJoined(bookingId: string, who: 'guest' | 'listener', at: number): Promise<void>;
  finish(bookingId: string, end: { endedAt: number | null; cause: SessionEndCause; connectedSeconds: number }): Promise<BookingSettlement>;
  // Admin
  adminOverview(): Promise<AdminBookingOverview>;
  adminCancel(actorId: string, bookingId: string, reason: string): Promise<void>;
  adminReviewNoShow(actorId: string, bookingId: string, decision: 'confirm' | 'reverse', reason: string): Promise<void>;
  // Server-backed adapters only (LiveBookingAdapter). The screens use these when present:
  /** Join + keep-alive about every 10 s; the server measures connected time and may settle. */
  heartbeat?(bookingId: string): Promise<{ connectedSeconds: number; serverNow: number; settlement: BookingSettlement | null }>;
  /** Settle if due (end reached or listener no-show). Null when nothing is due yet. */
  tick?(bookingId: string): Promise<BookingSettlement | null>;
  /** Booked windows inside a slot without guest identity, for free-window maths. */
  takenWindows?(slotId: string): Booking[];
  /** Listener's outstanding no-show penalty due. */
  myDue?(): Promise<{ duePaisa: number; recoveredPaisa: number }>;
}

/** Bookings that hold time inside a slot: the server's anonymous windows when available, else the list. */
export function slotHolds(adapter: BookingAdapter, slotId: string, bookings: Booking[]): Booking[] {
  return adapter.takenWindows ? adapter.takenWindows(slotId) : bookings.filter((b) => b.slotId === slotId);
}

export interface SettlementRecord extends BookingSettlement {
  readonly bookingId: string;
  readonly listenerId: string;
  readonly guestId: string;
  readonly penaltyDebitPaisa: number;
  readonly penaltyDuePaisa: number;
  readonly dueRecoveredPaisa: number;
  readonly settledAt: number;
  readonly review: 'none' | 'pending' | 'confirmed' | 'reversed';
}

export interface AuditEntry {
  readonly at: number;
  readonly actor: string;
  readonly action: string;
  readonly target: string;
  readonly reason: string;
}

export interface AdminBookingOverview {
  slots: AvailabilitySlot[];
  bookings: Booking[];
  settlements: SettlementRecord[];
  /** Outstanding penalty due per listener. Recovered from all future earnings (DECISION-002). */
  dues: Record<string, number>;
  /** Times each listener ended a booked session early, for Admin review (DECISION-007). */
  earlyEnds: Record<string, number>;
  audit: AuditEntry[];
}

type Joins = { guest: number | null; listener: number | null };

const MINUTE = 60_000;

/** In-memory demo adapter. Same rules as production will use; nothing leaves the phone. */
export class MockBookingAdapter implements BookingAdapter {
  readonly kind = 'mock' as const;
  /** Demo values. The live adapter reads the current Admin-configured regular rates (DECISION-008). */
  private rates: BookingRate[] = [
    { media: 'audio', customerPaisa: 500, listenerPaisa: 250 },
    { media: 'video', customerPaisa: 1000, listenerPaisa: 500 },
  ];
  private listeners = [{ id: 'demo-listener-1', nickname: 'নমুনা শ্রোতা ১' }, { id: 'demo-listener-2', nickname: 'নমুনা শ্রোতা ২' }];
  private slots: AvailabilitySlot[] = [];
  private bookings: Booking[] = [];
  private joins = new Map<string, Joins>();
  private balances = new Map<string, number>();
  private earnings = new Map<string, number>();
  private dues = new Map<string, number>();
  /** Unpaid part of each penalty (booking id -> paisa), oldest first, so a reversal can return what was already recovered. */
  private penaltyDueLeft = new Map<string, { listenerId: string; paisa: number }>();
  private earlyEnds = new Map<string, number>();
  private settlements: SettlementRecord[] = [];
  private audit: AuditEntry[] = [];
  private seq = 0;

  constructor(private readonly now: () => number = Date.now) {
    const start = Math.ceil((now() + 20 * MINUTE) / (5 * MINUTE)) * 5 * MINUTE;
    this.slots.push(
      { id: this.id('slot'), listenerId: 'demo-listener-1', startsAt: start, endsAt: start + 120 * MINUTE, maxDurationMinutes: 60, mode: 'audio_video', cancelled: false },
      { id: this.id('slot'), listenerId: 'demo-listener-2', startsAt: start + 24 * 60 * MINUTE, endsAt: start + 25 * 60 * MINUTE, maxDurationMinutes: 30, mode: 'audio', cancelled: false },
    );
  }

  private id(prefix: string) { this.seq += 1; return `${prefix}-${this.seq}`; }
  private log(actor: string, action: string, target: string, reason = '') { this.audit.unshift({ at: this.now(), actor, action, target, reason }); }
  private balance(userId: string) { if (!this.balances.has(userId)) this.balances.set(userId, 50_000); return this.balances.get(userId) ?? 0; }
  private replace(b: Booking) { this.bookings = this.bookings.map((x) => (x.id === b.id ? b : x)); }
  private find(id: string) { const b = this.bookings.find((x) => x.id === id); if (!b) throw new Error('বুকিং পাওয়া যায়নি।'); return b; }
  private slotOf(b: Booking) { const s = this.slots.find((x) => x.id === b.slotId); if (!s) throw new Error('স্লট পাওয়া যায়নি।'); return s; }

  async getRates() { return this.rates; }
  async getBalance(userId: string) { return this.balance(userId); }
  async listListeners() { return this.listeners; }
  async listSlots(listenerId?: string) { return this.slots.filter((s) => !listenerId || s.listenerId === listenerId); }
  async listBookings(f: { guestId?: string; listenerId?: string }) {
    return this.bookings.filter((b) => (!f.guestId || b.guestId === f.guestId) && (!f.listenerId || b.listenerId === f.listenerId))
      .sort((a, b) => a.startsAt - b.startsAt);
  }

  async saveSlot(listenerId: string, input: SlotInput, id?: string) {
    if (!this.listeners.some((l) => l.id === listenerId)) this.listeners.push({ id: listenerId, nickname: 'আপনি' });
    const others = this.slots.filter((s) => s.listenerId === listenerId && s.id !== id);
    const inSlot = id ? this.bookings.filter((b) => b.slotId === id) : [];
    const check = validateSlot(input, { now: this.now(), otherSlots: others, bookingsInSlot: inSlot });
    if (!check.ok) throw new Error(check.reason);
    const slot: AvailabilitySlot = { id: id ?? this.id('slot'), listenerId, ...input, cancelled: false };
    this.slots = id ? this.slots.map((s) => (s.id === id ? slot : s)) : [...this.slots, slot];
    this.log(listenerId, id ? 'slot.update' : 'slot.create', slot.id);
    return slot;
  }

  async removeSlot(listenerId: string, id: string) {
    const check = canRemoveSlot(this.bookings.filter((b) => b.slotId === id));
    if (!check.ok) throw new Error(check.reason);
    this.slots = this.slots.filter((s) => !(s.id === id && s.listenerId === listenerId));
    this.log(listenerId, 'slot.delete', id);
  }

  async book(guestId: string, slotId: string, req: BookingRequest) {
    const slot = this.slots.find((s) => s.id === slotId);
    if (!slot) throw new Error('স্লট পাওয়া যায়নি।');
    const rate = this.rates.find((r) => r.media === req.media);
    const result = validateBooking(req, {
      now: this.now(), slot, rate, balancePaisa: this.balance(guestId),
      listenerBookings: this.bookings.filter((b) => b.listenerId === slot.listenerId),
      guestBookings: this.bookings.filter((b) => b.guestId === guestId),
    });
    if (!result.ok) throw new Error(result.reason);
    this.balances.set(guestId, this.balance(guestId) - result.pricePaisa);
    const booking: Booking = {
      id: this.id('booking'), slotId, guestId, listenerId: slot.listenerId, media: req.media, startsAt: req.startsAt, endsAt: result.endsAt,
      customerPaisa: rate!.customerPaisa, listenerPaisa: rate!.listenerPaisa, reservedPaisa: result.pricePaisa, extensions: 0, status: 'confirmed',
    };
    this.bookings.push(booking);
    this.log(guestId, 'booking.create', booking.id, `reserved ${result.pricePaisa}`);
    return booking;
  }

  async extend(guestId: string, bookingId: string) {
    const b = this.find(bookingId);
    if (b.guestId !== guestId) throw new Error('এই বুকিং আপনার নয়।');
    const offer = extensionOffer(b, {
      now: this.now(), slot: this.slotOf(b), balancePaisa: this.balance(guestId),
      listenerBookings: this.bookings.filter((x) => x.listenerId === b.listenerId),
    });
    if (!offer.ok) throw new Error(offer.reason);
    this.balances.set(guestId, this.balance(guestId) - offer.pricePaisa);
    const next: Booking = { ...b, endsAt: offer.newEndsAt, reservedPaisa: b.reservedPaisa + offer.pricePaisa, extensions: b.extensions + 1 };
    this.replace(next);
    this.log(guestId, 'booking.extend', b.id, `+${BOOKING_RULES.extensionMinutes} min, reserved ${offer.pricePaisa}`);
    return next;
  }

  async markJoined(bookingId: string, who: 'guest' | 'listener', at: number) {
    const b = this.find(bookingId);
    const j = this.joins.get(bookingId) ?? { guest: null, listener: null };
    if (j[who] === null) j[who] = at;
    this.joins.set(bookingId, j);
    if (b.status === 'confirmed') this.replace({ ...b, status: 'active' });
  }

  async finish(bookingId: string, end: { endedAt: number | null; cause: SessionEndCause; connectedSeconds: number }) {
    const b = this.find(bookingId);
    if (!holdsTime(b)) throw new Error('বুকিং আগেই শেষ হয়েছে।');
    const j = this.joins.get(bookingId) ?? { guest: null, listener: null };
    const s = settleBooking({ booking: b, guestJoinedAt: j.guest, listenerJoinedAt: j.listener, endedAt: end.endedAt, endCause: end.cause, connectedSeconds: end.connectedSeconds });
    this.balances.set(b.guestId, this.balance(b.guestId) + s.guestRefundPaisa);
    let debit = 0; let due = 0; let recovered = 0;
    if (s.listenerPenaltyPaisa > 0) {
      ({ debitPaisa: debit, duePaisa: due } = applyPenalty(this.earnings.get(b.listenerId) ?? 0, s.listenerPenaltyPaisa));
      this.earnings.set(b.listenerId, (this.earnings.get(b.listenerId) ?? 0) - debit);
      this.dues.set(b.listenerId, (this.dues.get(b.listenerId) ?? 0) + due);
      if (due > 0) this.penaltyDueLeft.set(bookingId, { listenerId: b.listenerId, paisa: due });
    } else if (s.listenerEarningPaisa > 0) {
      const r = recoverDue(s.listenerEarningPaisa, this.dues.get(b.listenerId) ?? 0);
      recovered = r.recoveredPaisa;
      this.dues.set(b.listenerId, r.remainingDuePaisa);
      let left = recovered;
      for (const [id, p] of this.penaltyDueLeft) {
        if (left <= 0) break;
        if (p.listenerId !== b.listenerId) continue;
        const take = Math.min(left, p.paisa);
        left -= take;
        if (take === p.paisa) this.penaltyDueLeft.delete(id); else this.penaltyDueLeft.set(id, { ...p, paisa: p.paisa - take });
      }
      this.earnings.set(b.listenerId, (this.earnings.get(b.listenerId) ?? 0) + r.netEarningPaisa);
    }
    if (s.listenerEndedEarly) this.earlyEnds.set(b.listenerId, (this.earlyEnds.get(b.listenerId) ?? 0) + 1);
    this.replace({ ...b, status: s.outcome });
    this.settlements.unshift({
      ...s, bookingId, listenerId: b.listenerId, guestId: b.guestId, penaltyDebitPaisa: debit, penaltyDuePaisa: due,
      dueRecoveredPaisa: recovered, settledAt: this.now(), review: s.listenerPenaltyPaisa > 0 ? 'pending' : 'none',
    });
    this.log('system', `booking.settle.${s.outcome}`, bookingId, `refund ${s.guestRefundPaisa}, earning ${s.listenerEarningPaisa}, penalty ${s.listenerPenaltyPaisa}`);
    return s;
  }

  async adminOverview(): Promise<AdminBookingOverview> {
    return { slots: [...this.slots], bookings: [...this.bookings], settlements: [...this.settlements], dues: Object.fromEntries(this.dues), earlyEnds: Object.fromEntries(this.earlyEnds), audit: [...this.audit] };
  }

  async adminCancel(actorId: string, bookingId: string, reason: string) {
    if (!reason.trim()) throw new Error('কারণ লিখুন।');
    const b = this.find(bookingId);
    if (!holdsTime(b)) throw new Error('এই বুকিং বাতিল করা যাবে না।');
    this.balances.set(b.guestId, this.balance(b.guestId) + b.reservedPaisa);
    this.replace({ ...b, status: 'cancelled' });
    this.log(actorId, 'booking.admin_cancel', bookingId, reason);
  }

  async adminReviewNoShow(actorId: string, bookingId: string, decision: 'confirm' | 'reverse', reason: string) {
    if (!reason.trim()) throw new Error('কারণ লিখুন।');
    const rec = this.settlements.find((x) => x.bookingId === bookingId && x.review === 'pending');
    if (!rec) throw new Error('রিভিউ বাকি এমন নো-শো পাওয়া যায়নি।');
    if (decision === 'reverse') {
      // BOOKING-OPEN-07 (approved): deducted penalty returned, unpaid due cancelled, any guest refund stays.
      // Reason and audit entry are mandatory (checked above, logged below).
      // Any part of the due already recovered from later earnings is paid back too.
      const unpaid = this.penaltyDueLeft.get(bookingId)?.paisa ?? 0;
      const alreadyRecovered = rec.penaltyDuePaisa - unpaid;
      this.penaltyDueLeft.delete(bookingId);
      this.earnings.set(rec.listenerId, (this.earnings.get(rec.listenerId) ?? 0) + rec.penaltyDebitPaisa + alreadyRecovered);
      this.dues.set(rec.listenerId, Math.max(0, (this.dues.get(rec.listenerId) ?? 0) - unpaid));
    }
    this.settlements = this.settlements.map((x) => (x === rec ? { ...x, review: decision === 'confirm' ? 'confirmed' : 'reversed' } : x));
    this.log(actorId, `booking.no_show_${decision}`, bookingId, reason);
  }
}

let shared: BookingAdapter | null = null;

/** One adapter per app run. Mock by default; the live adapter (./live-adapter) is set only after staging approval. */
export function getBookingAdapter(): BookingAdapter {
  shared ??= new MockBookingAdapter();
  return shared;
}

/** Switch to another adapter, e.g. new LiveBookingAdapter(supabase) once the booking backend is approved. */
export function setBookingAdapter(adapter: BookingAdapter) {
  shared = adapter;
}
