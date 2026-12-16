import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  AvailabilitySlot, Booking, BookingRate, BookingRequest, BookingSettlement, SessionEndCause, SlotInput,
} from '@opurnota/shared-core';
import type { AdminBookingOverview, BookingAdapter } from './adapter';

/**
 * Booking adapter backed by the sandbox booking backend
 * (supabase/sandbox/migrations/20261216010000_booking_backend.sql). The server is the authority for every
 * rule, every amount and every time: the `at`, `endedAt` and `connectedSeconds` the screens pass are ignored,
 * the server uses its own clock and the connected time it measured from heartbeats.
 *
 * Not used by default. The apps stay on the mock until GK approves the staging backend and the server flag
 * calls.scheduled_bookings is switched on. Use it with setBookingAdapter(new LiveBookingAdapter(client)).
 *
 * Session flow for the screens (step 9 calling):
 *   - call heartbeat(bookingId) on join and every ~10 s while in the session;
 *   - call finish() when the user taps End (Guest end = no refund, Listener end = unused time refunded);
 *   - call tick(bookingId) when the countdown reaches 0 to get the settlement.
 */
export class LiveBookingAdapter implements BookingAdapter {
  readonly kind = 'live' as const;
  private takenBySlot = new Map<string, { startsAt: number; endsAt: number; media: Booking['media'] }[]>();

  constructor(private readonly db: SupabaseClient) {}

  private async rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
    // The live database keeps the website's own booking_* functions, so the native ones are named native_booking_*.
    // Sandbox/staging still use the plain names: try the native name first, fall back when it does not exist.
    const nativeName = fn.startsWith('booking_') ? `native_${fn}` : null;
    let res = await this.db.rpc(nativeName ?? fn, args);
    if (nativeName && res.error && (res.error.code === 'PGRST202' || res.error.code === '42883')) res = await this.db.rpc(fn, args);
    if (res.error) throw new Error(bookingErrorText(res.error.message));
    return res.data as T;
  }

  getRates() { return this.rpc<BookingRate[]>('booking_rates'); }

  async getBalance(userId: string) {
    const { data, error } = await this.db.from('cash_wallets').select('balance_paisa').eq('user_id', userId).maybeSingle();
    if (error) throw new Error(bookingErrorText(error.message));
    return Number(data?.balance_paisa ?? 0);
  }

  listListeners() { return this.rpc<{ id: string; nickname: string }[]>('booking_listeners'); }

  async listSlots(listenerId?: string) {
    const rows = await this.rpc<(AvailabilitySlot & { taken: { startsAt: number; endsAt: number; media: Booking['media'] }[] })[]>(
      'booking_slots', { p_listener: listenerId ?? null });
    for (const r of rows) this.takenBySlot.set(r.id, r.taken);
    return rows.map(({ taken: _taken, ...slot }) => slot as AvailabilitySlot);
  }

  /**
   * The caller's own bookings. Other guests' bookings are never sent to a Guest; for free-window maths use
   * takenWindows(slotId) after listSlots().
   */
  async listBookings(_filter: { guestId?: string; listenerId?: string }) {
    const rows = await this.rpc<(Booking & { settlement: unknown })[]>('booking_my_bookings');
    return rows.map(({ settlement: _s, ...b }) => b as Booking);
  }

  /** Booked windows inside a slot (no guest identity), as anonymous holding bookings for freeWindows(). */
  takenWindows(slotId: string): Booking[] {
    return (this.takenBySlot.get(slotId) ?? []).map((w, i) => ({
      id: `taken-${slotId}-${i}`, slotId, guestId: '', listenerId: '', media: w.media, startsAt: w.startsAt, endsAt: w.endsAt,
      customerPaisa: 0, listenerPaisa: 0, reservedPaisa: 0, extensions: 0, status: 'confirmed',
    }));
  }

  saveSlot(_listenerId: string, input: SlotInput, id?: string) {
    return this.rpc<AvailabilitySlot>('booking_save_slot', {
      p_id: id ?? null, p_starts_at: new Date(input.startsAt).toISOString(), p_ends_at: new Date(input.endsAt).toISOString(),
      p_max_minutes: input.maxDurationMinutes, p_mode: input.mode,
    });
  }

  async removeSlot(_listenerId: string, id: string) { await this.rpc('booking_remove_slot', { p_id: id }); }

  book(_guestId: string, slotId: string, req: BookingRequest) {
    return this.rpc<Booking>('booking_book', {
      p_slot: slotId, p_starts_at: new Date(req.startsAt).toISOString(), p_minutes: req.minutes, p_media: req.media,
    });
  }

  extend(_guestId: string, bookingId: string) { return this.rpc<Booking>('booking_extend', { p_booking: bookingId }); }

  /** Join = first heartbeat. Server time is used, not `at`. */
  async markJoined(bookingId: string, _who: 'guest' | 'listener', _at: number) { await this.heartbeat(bookingId); }

  heartbeat(bookingId: string) {
    return this.rpc<Booking & { connectedSeconds: number; serverNow: number; settlement: BookingSettlement | null }>(
      'booking_heartbeat', { p_booking: bookingId });
  }

  /** Settle now if its time has come (end reached, or listener no-show). Null when nothing is due yet. */
  tick(bookingId: string) { return this.rpc<BookingSettlement | null>('booking_tick', { p_booking: bookingId }); }

  /** The signed-in party ends the session now. The server decides the cause from who ended it. */
  async finish(bookingId: string, _end: { endedAt: number | null; cause: SessionEndCause; connectedSeconds: number }) {
    const due = await this.tick(bookingId);
    return due ?? this.rpc<BookingSettlement>('booking_end', { p_booking: bookingId });
  }

  /** Listener: outstanding no-show penalty due and how much was recovered so far. */
  myDue() { return this.rpc<{ duePaisa: number; recoveredPaisa: number }>('booking_my_due'); }

  adminOverview() { return this.rpc<AdminBookingOverview>('admin_booking_overview'); }

  async adminCancel(_actorId: string, bookingId: string, reason: string) {
    await this.rpc('admin_booking_cancel', { p_booking: bookingId, p_reason: reason });
  }

  async adminReviewNoShow(_actorId: string, bookingId: string, decision: 'confirm' | 'reverse', reason: string) {
    await this.rpc('admin_booking_review_no_show', { p_booking: bookingId, p_decision: decision, p_reason: reason });
  }
}

/** Server error -> short Bengali text for the screens. */
export function bookingErrorText(message: string): string {
  const map: [string, string][] = [
    ['feature_off', 'বুকিং এখনো চালু হয়নি।'],
    ['Minimum booking is 10', 'কমপক্ষে ১০ মিনিট বুক করতে হবে।'],
    ['Longer than this slot', 'এই স্লটে এত সময় বুক করা যায় না।'],
    ['Audio only slot', 'এই স্লটে শুধু অডিও সেশন হয়।'],
    ['Rate not set', 'রেট পাওয়া যায়নি।'],
    ['Start at least 1 minute', 'শুরুর সময় অন্তত ১ মিনিট পরে হতে হবে।'],
    ['Outside the listener free time', 'সময়টি শ্রোতার ফ্রি সময়ের বাইরে।'],
    ['Listener has another booking', 'এই সময়ে শ্রোতার আরেকটি বুকিং আছে।'],
    ['You have another booking', 'এই সময়ে আপনার আরেকটি বুকিং আছে।'],
    ['Insufficient', 'ব্যালেন্স যথেষ্ট নয়। আগে টাকা যোগ করুন।'],
    ['Extension only in the last 2 minutes', 'শেষের ২ মিনিট আগে সময় বাড়ানো যায়।'],
    ['Listener free time is over', 'শ্রোতার ফ্রি সময় শেষ।'],
    ['Listener has the next booking', 'শ্রোতার পরের বুকিং আছে।'],
    ['Session not open yet', 'সেশন শুরুর ২ মিনিট আগে খুলবে।'],
    ['No-show deadline passed', '৫ মিনিট পেরিয়ে গেছে, এই সেশনে আর যোগ দেওয়া যাবে না।'],
    ['Slot in the past', 'অতীতের সময়ে স্লট দেওয়া যাবে না।'],
    ['Slot must be at least 10', 'স্লট কমপক্ষে ১০ মিনিটের হতে হবে।'],
    ['Overlaps another slot', 'এই সময়ে আপনার আরেকটি স্লট আছে।'],
    ['Slot has bookings', 'এই স্লটে বুকিং আছে। অ্যাডমিনের মাধ্যমে বাতিল করতে হবে।'],
    ['Booked time would fall outside', 'বুক করা সময় স্লটের বাইরে যাবে, তাই এভাবে বদলানো যাবে না।'],
    ['Slot has a video booking', 'ভিডিও বুকিং আছে, তাই শুধু অডিও করা যাবে না।'],
    ['Reason required', 'কারণ লিখুন।'],
    ['Account blocked', 'আপনার অ্যাকাউন্ট এখন ব্যবহার করা যাচ্ছে না।'],
  ];
  return map.find(([k]) => message.includes(k))?.[1] ?? 'কাজটি হয়নি। আবার চেষ্টা করুন।';
}
