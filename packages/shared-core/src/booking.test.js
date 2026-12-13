import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BOOKING_RULES, validateSlot, canRemoveSlot, slotStatus, freeWindows, validateBooking, extensionOffer,
  sessionPhase, dueReminder, connectedSecondsInWindow, settleBooking, applyPenalty, recoverDue,
  noShowPenaltyPaisa, earningForSeconds, startedMinuteChargePaisa, dhakaTimeToMs, dhakaDay, slotMatches, clashes,
} from './booking.ts';

const M = 60_000;
const now = Date.parse('2026-12-14T03:00:00Z'); // 09:00 Dhaka
const slot = { id: 's1', listenerId: 'L', startsAt: now + 60 * M, endsAt: now + 180 * M, maxDurationMinutes: 60, mode: 'audio', cancelled: false };
const audio = { media: 'audio', customerPaisa: 500, listenerPaisa: 250 };
const booking = (o = {}) => ({
  id: 'b1', slotId: 's1', guestId: 'G', listenerId: 'L', media: 'audio', startsAt: slot.startsAt, endsAt: slot.startsAt + 30 * M,
  customerPaisa: 500, listenerPaisa: 250, reservedPaisa: 15_000, extensions: 0, status: 'confirmed', ...o,
});

test('slot validation: length, max duration, past, overlap, bookings', () => {
  const base = { startsAt: now + 10 * M, endsAt: now + 40 * M, maxDurationMinutes: 30, mode: 'audio' };
  assert.equal(validateSlot(base, { now, otherSlots: [] }).ok, true);
  assert.equal(validateSlot({ ...base, endsAt: now + 19 * M }, { now, otherSlots: [] }).ok, false);
  assert.equal(validateSlot({ ...base, maxDurationMinutes: 9 }, { now, otherSlots: [] }).ok, false);
  assert.equal(validateSlot({ ...base, maxDurationMinutes: 31 }, { now, otherSlots: [] }).ok, false);
  assert.equal(validateSlot({ ...base, startsAt: now - M }, { now, otherSlots: [] }).ok, false);
  assert.equal(validateSlot({ ...base, startsAt: now + 70 * M, endsAt: now + 90 * M, maxDurationMinutes: 20 }, { now, otherSlots: [slot] }).ok, false);
  assert.equal(validateSlot({ ...base, startsAt: now + 70 * M, endsAt: now + 90 * M, maxDurationMinutes: 20 }, { now, otherSlots: [{ ...slot, cancelled: true }] }).ok, true);
  const edit = { startsAt: slot.startsAt + 10 * M, endsAt: slot.endsAt, maxDurationMinutes: 60, mode: 'audio' };
  assert.equal(validateSlot(edit, { now, otherSlots: [], bookingsInSlot: [booking()] }).ok, false);
  assert.equal(validateSlot({ ...edit, startsAt: slot.startsAt, mode: 'audio' }, { now, otherSlots: [], bookingsInSlot: [booking({ media: 'video' })] }).ok, false);
  assert.equal(canRemoveSlot([booking()]).ok, false);
  assert.equal(canRemoveSlot([booking({ status: 'cancelled' })]).ok, true);
});

test('free windows keep a 1 minute buffer and status follows bookings', () => {
  const w = freeWindows(slot, [booking()], now);
  assert.deepEqual(w, [{ startsAt: slot.startsAt + 35 * M, endsAt: slot.endsAt }]);
  assert.equal(slotStatus(slot, [booking()], now), 'available');
  const full = booking({ endsAt: slot.endsAt, reservedPaisa: 60_000 });
  assert.equal(slotStatus(slot, [full], now), 'booked');
  assert.equal(slotStatus(slot, [full], slot.startsAt + M), 'active');
  assert.equal(slotStatus(slot, [full], slot.endsAt), 'completed');
  assert.equal(slotStatus({ ...slot, cancelled: true }, [], now), 'cancelled');
  assert.equal(clashes(0, 10 * M, 10 * M + 30_000, 20 * M), true);
  assert.equal(clashes(0, 10 * M, 11 * M, 20 * M), false);
});

test('booking: minimum 10 minutes, inside slot, no clash, buffer, mode, balance', () => {
  const ctx = { now, slot, listenerBookings: [booking()], guestBookings: [], rate: audio, balancePaisa: 100_000 };
  const good = validateBooking({ startsAt: slot.startsAt + 31 * M, minutes: 10, media: 'audio' }, ctx);
  assert.deepEqual(good, { ok: true, pricePaisa: 5000, endsAt: slot.startsAt + 41 * M });
  assert.equal(validateBooking({ startsAt: slot.startsAt + 30 * M + 30_000, minutes: 10, media: 'audio' }, ctx).ok, false, 'buffer');
  assert.equal(validateBooking({ startsAt: slot.startsAt + 40 * M, minutes: 9, media: 'audio' }, ctx).ok, false);
  assert.equal(validateBooking({ startsAt: slot.startsAt + 40 * M, minutes: 61, media: 'audio' }, ctx).ok, false);
  assert.equal(validateBooking({ startsAt: slot.endsAt - 5 * M, minutes: 10, media: 'audio' }, ctx).ok, false);
  assert.equal(validateBooking({ startsAt: slot.startsAt + 40 * M, minutes: 10, media: 'video' }, { ...ctx, rate: { ...audio, media: 'video' } }).ok, false);
  assert.equal(validateBooking({ startsAt: slot.startsAt + 40 * M, minutes: 10, media: 'audio' }, { ...ctx, balancePaisa: 4999 }).ok, false);
  assert.equal(validateBooking({ startsAt: slot.startsAt + 40 * M, minutes: 10, media: 'audio' }, { ...ctx, guestBookings: [booking({ id: 'x', startsAt: slot.startsAt + 45 * M, endsAt: slot.startsAt + 55 * M })] }).ok, false);
});

test('extension only in the last 2 minutes and never over another booking', () => {
  const b = booking({ status: 'active' });
  const at = b.endsAt - 90_000;
  const ctx = { now: at, slot, listenerBookings: [b], balancePaisa: 10_000 };
  assert.deepEqual(extensionOffer(b, ctx), { ok: true, newEndsAt: b.endsAt + 10 * M, pricePaisa: 5000 });
  assert.equal(extensionOffer(b, { ...ctx, now: b.endsAt - 3 * M }).ok, false);
  const next = booking({ id: 'b2', guestId: 'H', startsAt: b.endsAt + 10 * M, endsAt: b.endsAt + 30 * M });
  assert.equal(extensionOffer(b, { ...ctx, listenerBookings: [b, next] }).ok, false, 'buffer before next booking');
  assert.equal(extensionOffer(b, { ...ctx, listenerBookings: [b, { ...next, status: 'cancelled' }] }).ok, true);
  assert.equal(extensionOffer(b, { ...ctx, slot: { ...slot, endsAt: b.endsAt + 5 * M } }).ok, false, 'slot end');
  assert.equal(extensionOffer(b, { ...ctx, balancePaisa: 4999 }).ok, false);
});

test('phases, reminders and connected time inside the window', () => {
  const b = booking();
  assert.equal(sessionPhase(b, b.startsAt - 3 * M), 'upcoming');
  assert.equal(sessionPhase(b, b.startsAt - M), 'joinable');
  assert.equal(sessionPhase(b, b.startsAt), 'live');
  assert.equal(sessionPhase(b, b.endsAt - 2 * M), 'ending_soon');
  assert.equal(sessionPhase(b, b.endsAt), 'ended');
  assert.equal(dueReminder(b, b.startsAt - 40 * M, []), null);
  assert.equal(dueReminder(b, b.startsAt - 20 * M, []), 1800);
  assert.equal(dueReminder(b, b.startsAt - 4 * M, [1800]), 300);
  assert.equal(dueReminder(b, b.startsAt - 4 * M, [1800, 300]), null);
  assert.equal(connectedSecondsInWindow(b, [{ from: b.startsAt - 2 * M, to: b.startsAt + M }, { from: b.endsAt - M, to: b.endsAt + 5 * M }]), 120);
});

test('settlement follows BOOKING-DECISION-003/005/006/007/009/010/012', () => {
  const b = booking(); // 30 min, ৳150 reserved, ৳5/min guest, ৳2.50/min listener
  const run = (o) => settleBooking({ booking: b, guestJoinedAt: b.startsAt, listenerJoinedAt: b.startsAt, endedAt: null, endCause: 'time_up_or_guest', connectedSeconds: 1800, ...o });

  const full = run({});
  assert.equal(full.guestChargePaisa, 15_000);
  assert.equal(full.guestRefundPaisa, 0);
  assert.equal(full.listenerEarningPaisa, 7500);
  assert.equal(full.platformPaisa, 7500);

  // DECISION-010: guest late / early leave = full fee; listener paid connected seconds only.
  const guestLate = run({ guestJoinedAt: b.startsAt + 10 * M, endedAt: b.startsAt + 20 * M, connectedSeconds: 600 });
  assert.equal(guestLate.guestRefundPaisa, 0);
  assert.equal(guestLate.listenerEarningPaisa, 2500);
  assert.equal(guestLate.platformPaisa, 12_500);

  // DECISION-003: guest never joins = no refund, listener earns nothing.
  const guestNoShow = run({ guestJoinedAt: null, connectedSeconds: 0 });
  assert.equal(guestNoShow.guestRefundPaisa, 0);
  assert.equal(guestNoShow.listenerEarningPaisa, 0);

  // DECISION-006/009: listener 3 min late -> 27 started minutes charged.
  const lLate = run({ listenerJoinedAt: b.startsAt + 3 * M, connectedSeconds: 1620 });
  assert.equal(lLate.listenerLateSeconds, 180);
  assert.equal(lLate.guestChargePaisa, 13_500);
  assert.equal(lLate.guestRefundPaisa, 1500);
  assert.equal(lLate.listenerEarningPaisa, 6750);

  // Started-minute ceiling: 150 s late -> 1650 s chargeable -> 28 minutes.
  const lLateOdd = run({ listenerJoinedAt: b.startsAt + 150_000, connectedSeconds: 1650 });
  assert.equal(lLateOdd.guestChargePaisa, 14_000);
  assert.equal(lLateOdd.listenerEarningPaisa, 6875);

  // DECISION-012: listener 2 min late, then guest leaves at minute 5 -> only the 2 late minutes refunded.
  const mixed = run({ listenerJoinedAt: b.startsAt + 2 * M, endedAt: b.startsAt + 5 * M, connectedSeconds: 180 });
  assert.equal(mixed.guestRefundPaisa, 1000);
  assert.equal(mixed.listenerEarningPaisa, 750);

  // Listener late is counted only while the guest was waiting.
  assert.equal(run({ guestJoinedAt: b.startsAt + 2 * M, listenerJoinedAt: b.startsAt + 3 * M }).listenerLateSeconds, 60);

  // DECISION-007/010: listener ends early -> unused time not charged, no penalty, flagged for review.
  const early = run({ endedAt: b.startsAt + 20 * M, endCause: 'listener_or_system', connectedSeconds: 1200 });
  assert.equal(early.refundedEarlyEndSeconds, 600);
  assert.equal(early.guestRefundPaisa, 5000);
  assert.equal(early.listenerPenaltyPaisa, 0);
  assert.equal(early.listenerEndedEarly, true);

  // Verified technical loss is not charged.
  assert.equal(run({ verifiedTechnicalLossSeconds: 120, connectedSeconds: 1680 }).guestRefundPaisa, 1000);

  // OPEN-02: both late -> delay counted from guest ready; deadline still from booked start.
  const bothLate = run({ guestJoinedAt: b.startsAt + 4 * M, listenerJoinedAt: b.startsAt + 5 * M - 1000, connectedSeconds: 1500 });
  assert.equal(bothLate.outcome, 'completed');
  assert.equal(bothLate.listenerLateSeconds, 59);
  assert.equal(run({ guestJoinedAt: b.startsAt + 4 * M, listenerJoinedAt: b.startsAt + 5 * M, connectedSeconds: 0 }).outcome, 'listener_no_show');

  // OPEN-03: neither came -> no refund, no pay, penalty to platform.
  const both = run({ guestJoinedAt: null, listenerJoinedAt: null, connectedSeconds: 0 });
  assert.equal(both.outcome, 'both_no_show');
  assert.equal(both.guestRefundPaisa, 0);
  assert.equal(both.guestChargePaisa, 15_000);
  assert.equal(both.listenerEarningPaisa, 0);
  assert.equal(both.listenerPenaltyPaisa, 1500);
  assert.equal(both.platformPaisa, 15_000);

  // Listener absent 5 minutes: full refund, 10% penalty half-up.
  const ns = run({ listenerJoinedAt: b.startsAt + 5 * M, connectedSeconds: 0 });
  assert.equal(ns.outcome, 'listener_no_show');
  assert.equal(ns.guestRefundPaisa, 15_000);
  assert.equal(ns.listenerPenaltyPaisa, 1500);
  assert.equal(ns.listenerEarningPaisa, 0);
});

test('penalty, due recovery and rounding helpers', () => {
  assert.deepEqual(applyPenalty(1000, 1500), { debitPaisa: 1000, duePaisa: 500 });
  assert.deepEqual(applyPenalty(5000, 1500), { debitPaisa: 1500, duePaisa: 0 });
  assert.deepEqual(recoverDue(300, 500), { recoveredPaisa: 300, netEarningPaisa: 0, remainingDuePaisa: 200 });
  assert.deepEqual(recoverDue(800, 500), { recoveredPaisa: 500, netEarningPaisa: 300, remainingDuePaisa: 0 });
  assert.equal(noShowPenaltyPaisa(5005), 501);
  assert.equal(noShowPenaltyPaisa(5004), 500);
  assert.equal(noShowPenaltyPaisa(5),1);
  assert.equal(earningForSeconds(1, 250), 4);
  assert.equal(startedMinuteChargePaisa(61, 500), 1000);
  assert.equal(earningForSeconds(59, 250), 246);
  assert.equal(BOOKING_RULES.minBookingMinutes, 10);
});

test('Dhaka time helpers and browse filter', () => {
  assert.equal(dhakaTimeToMs('2026-12-14', '09:00'), now);
  assert.equal(dhakaTimeToMs('2026-12-14', '25:00'), null);
  assert.equal(dhakaDay(Date.parse('2026-12-13T18:00:00Z')), '2026-12-14');
  const free = freeWindows(slot, [], now);
  const rates = [audio, { media: 'video', customerPaisa: 1000, listenerPaisa: 500 }];
  assert.equal(slotMatches(slot, free, rates, { date: '2026-12-14' }), true);
  assert.equal(slotMatches(slot, free, rates, { date: '2026-12-15' }), false);
  assert.equal(slotMatches(slot, free, rates, { media: 'video' }), false);
  assert.equal(slotMatches(slot, free, rates, { maxRatePaisa: 400 }), false);
  assert.equal(slotMatches(slot, free, rates, { fromHour: 10, toHour: 12 }), true);
  assert.equal(slotMatches(slot, free, rates, { fromHour: 18 }), false);
  assert.equal(slotMatches(slot, [], rates, {}), false);
});
