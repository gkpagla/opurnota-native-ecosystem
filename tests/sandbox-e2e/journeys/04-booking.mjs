// Journey 4: Booking Slots v1, end to end through the same adapter the Guest, Listener and Admin screens use.
//
// There is no booking backend yet (BOOKING-DECISION-004: mock until staging is approved), so this journey drives
// packages/native-ui/src/booking/adapter.ts (MockBookingAdapter) with a controllable clock. Every money rule
// comes from packages/shared-core/src/booking.ts. When the live adapter and server functions exist, the same
// scenarios must be re-run against them.
//
// Decisions covered (source: TASKS/booking-slots-v1-decisions.md in this repo, which points at the approved
// gkpagla/kotha-bolar-platform@a1ff656 TASKS/booking-slots-v1-decisions.md):
// BOOKING-DECISION-001..012, BOOKING-OPEN-02, OPEN-03, OPEN-07.
import assert from 'node:assert/strict';
import {
  BOOKING_RULES, settleBooking, earningForSeconds, noShowPenaltyPaisa, startedMinuteChargePaisa, freeWindows,
  sessionPhase, dueReminder, recoverDue, applyPenalty,
} from '@opurnota/shared-core';
import { MockBookingAdapter } from '../../../packages/native-ui/src/booking/adapter.ts';

const M = 60_000;
const S = 1_000;
const T0 = Date.parse('2026-12-14T03:00:00Z'); // 09:00 Dhaka
const AUDIO = { customer: 500, listener: 250 }; // mock adapter demo rates (Admin sets real ones, DECISION-008)

/** A fresh app world: one Listener slot 10:00-12:00 Dhaka, audio+video, max 60 min. */
async function world() {
  const clock = { now: T0 };
  const app = new MockBookingAdapter(() => clock.now);
  const slot = await app.saveSlot('L', { startsAt: T0 + 60 * M, endsAt: T0 + 180 * M, maxDurationMinutes: 60, mode: 'audio_video' });
  return { clock, app, slot };
}

async function bookAt(app, slot, guest, offsetMin, minutes, media = 'audio') {
  return app.book(guest, slot.id, { startsAt: slot.startsAt + offsetMin * M, minutes, media });
}

async function settlementOf(app, bookingId) {
  return (await app.adminOverview()).settlements.find((s) => s.bookingId === bookingId);
}

export default async function booking(w) {
  const t = w.counter('booking');

  // --- Listener publishes free time -----------------------------------------------------------------
  {
    const { app, slot } = await world();
    await assert.rejects(() => app.saveSlot('L', { startsAt: T0 + 10 * M, endsAt: T0 + 19 * M, maxDurationMinutes: 10, mode: 'audio' }));
    await assert.rejects(() => app.saveSlot('L', { startsAt: T0 - M, endsAt: T0 + 30 * M, maxDurationMinutes: 10, mode: 'audio' }));
    await assert.rejects(() => app.saveSlot('L', { startsAt: slot.startsAt + 30 * M, endsAt: slot.endsAt + 30 * M, maxDurationMinutes: 30, mode: 'audio' }));
    t.check('Listener slot: under 10 min, in the past, or overlapping own slot is refused');
    assert.equal((await app.listSlots('L')).length, 1);
    t.check('Listener publishes a free-time slot (audio + video, max 60 min) and Guests can list it');
  }

  // --- Guest books; rules at booking time -----------------------------------------------------------
  {
    const { app, slot } = await world();
    const before = await app.getBalance('G');
    await assert.rejects(() => bookAt(app, slot, 'G', 0, 9), /১০ মিনিট/);
    t.check('minimum booking is 10 minutes');
    await assert.rejects(() => bookAt(app, slot, 'G', 0, 61));
    t.check('booking longer than the slot maximum is refused');
    const b = await bookAt(app, slot, 'G', 0, 30);
    assert.equal(b.reservedPaisa, 30 * AUDIO.customer);
    assert.equal(await app.getBalance('G'), before - 15_000);
    t.check('30-minute audio booking reserves ৳150 from the Guest balance at booking time');
    await assert.rejects(() => app.book('G2', slot.id, { startsAt: slot.startsAt + 30 * M + 30 * S, minutes: 10, media: 'audio' }));
    t.check('another booking inside the 1-minute buffer is refused');
    const next = await app.book('G2', slot.id, { startsAt: slot.startsAt + 35 * M, minutes: 10, media: 'video' });
    assert.equal(next.reservedPaisa, 10 * 1_000);
    t.check('next booking after the buffer works; video uses the video rate in an audio+video slot');
    assert.deepEqual(freeWindows(slot, await app.listBookings({ listenerId: 'L' }), T0), [{ startsAt: slot.startsAt + 50 * M, endsAt: slot.endsAt }]);
    t.check('Guests only see free windows that keep the 1-minute buffer');
    const audioOnly = await app.saveSlot('L2', { startsAt: T0 + 60 * M, endsAt: T0 + 120 * M, maxDurationMinutes: 30, mode: 'audio' });
    await assert.rejects(() => app.book('G3', audioOnly.id, { startsAt: audioOnly.startsAt, minutes: 10, media: 'video' }));
    t.check('video cannot be booked in an audio-only slot');
    await assert.rejects(() => app.book('G', slot.id, { startsAt: slot.startsAt + 60 * M, minutes: 60, media: 'video' }), /ব্যালেন্স/);
    t.check('booking more than the balance is refused (balance is taken at booking)');
    await assert.rejects(() => app.removeSlot('L', slot.id));
    t.check('Listener cannot delete a slot that has bookings');
    assert.equal(typeof app.cancelByGuest, 'undefined');
    t.check('Guest has no cancel action for a confirmed booking (DECISION-001)');
    await assert.rejects(() => app.adminCancel('A', b.id, '  '));
    const balanceBefore = await app.getBalance('G');
    await app.adminCancel('A', b.id, 'listener family emergency, verified');
    assert.equal(await app.getBalance('G'), balanceBefore + 15_000);
    const audit = (await app.adminOverview()).audit.find((a) => a.action === 'booking.admin_cancel');
    assert.equal(audit.reason, 'listener family emergency, verified');
    t.check('Admin cancel needs a reason, refunds in full and writes an audit entry (DECISION-001)');
  }

  // --- Reminders, join window, ending warning --------------------------------------------------------
  {
    const b = { startsAt: T0 + 60 * M, endsAt: T0 + 90 * M };
    assert.equal(dueReminder(b, b.startsAt - 30 * M, []), 30 * 60);
    assert.equal(dueReminder(b, b.startsAt - 5 * M, [1800]), 5 * 60);
    assert.equal(sessionPhase(b, b.startsAt - 3 * M), 'upcoming');
    assert.equal(sessionPhase(b, b.startsAt - 2 * M), 'joinable');
    assert.equal(sessionPhase(b, b.startsAt), 'live');
    assert.equal(sessionPhase(b, b.endsAt - 2 * M), 'ending_soon');
    assert.equal(sessionPhase(b, b.endsAt), 'ended');
    t.check('reminders at 30 and 5 minutes, join opens 2 minutes early, ending warning 2 minutes before the end');
  }

  /** Book 30 min audio at slot start, then play out joins and the end. Returns the settlement + balances. */
  async function play({ guestJoin, listenerJoin, endedAt = null, cause = 'time_up_or_guest', connected, earningsBefore = 0 /* connected seconds of an earlier 10-min booking */ }) {
    const { clock, app, slot } = await world();
    if (earningsBefore) {
      // Give the Listener prior earnings through a normal earlier booking (no shortcuts into private state).
      const early = await app.saveSlot('L', { startsAt: T0 + 5 * M, endsAt: T0 + 40 * M, maxDurationMinutes: 30, mode: 'audio' });
      const e = await app.book('Gx', early.id, { startsAt: early.startsAt, minutes: 10, media: 'audio' });
      await app.markJoined(e.id, 'guest', e.startsAt); await app.markJoined(e.id, 'listener', e.startsAt);
      clock.now = e.endsAt;
      await app.finish(e.id, { endedAt: null, cause: 'time_up_or_guest', connectedSeconds: earningsBefore });
      clock.now = T0;
    }
    const b = await bookAt(app, slot, 'G', 0, 30);
    const balanceAfterBooking = await app.getBalance('G');
    if (guestJoin !== null) await app.markJoined(b.id, 'guest', b.startsAt + guestJoin * S);
    if (listenerJoin !== null) await app.markJoined(b.id, 'listener', b.startsAt + listenerJoin * S);
    clock.now = b.endsAt;
    const s = await app.finish(b.id, { endedAt: endedAt === null ? null : b.startsAt + endedAt * S, cause, connectedSeconds: connected });
    const record = await settlementOf(app, b.id);
    const overview = await app.adminOverview();
    return { app, b, s, record, overview, guestBalance: await app.getBalance('G'), balanceAfterBooking };
  }

  const conserve = (r) => {
    assert.equal(r.s.guestChargePaisa + r.s.guestRefundPaisa, r.b.reservedPaisa, 'charge + refund = reserved');
    assert.equal(r.guestBalance, r.balanceAfterBooking + r.s.guestRefundPaisa, 'refund reaches the Guest balance');
  };

  // --- Normal session ----------------------------------------------------------------------------------
  {
    const r = await play({ guestJoin: 0, listenerJoin: 0, connected: 1800 });
    conserve(r);
    assert.equal(r.s.outcome, 'completed');
    assert.equal(r.s.guestChargePaisa, 15_000);
    assert.equal(r.s.listenerEarningPaisa, earningForSeconds(1800, AUDIO.listener));
    assert.equal(r.s.platformPaisa, 15_000 - r.s.listenerEarningPaisa);
    t.check('on-time 30-minute session: Guest pays ৳150, Listener earns per connected second, platform gets the rest');
  }

  // --- Guest-side: early leave, late join, no-show = no refund (DECISION-003, 010) ------------------------
  {
    const early = await play({ guestJoin: 0, listenerJoin: 0, endedAt: 12 * 60, connected: 720 });
    conserve(early);
    assert.equal(early.s.guestRefundPaisa, 0);
    assert.equal(early.s.listenerEarningPaisa, earningForSeconds(720, AUDIO.listener));
    t.check('Guest leaves after 12 min: full booked fee, no refund; Listener paid for 12 connected minutes');
    const late = await play({ guestJoin: 8 * 60, listenerJoin: 0, connected: 22 * 60 });
    conserve(late);
    assert.equal(late.s.guestRefundPaisa, 0);
    assert.equal(late.s.listenerLateSeconds, 0);
    t.check('Guest joins 8 min late: full fee, no refund (DECISION-010)');
    const absent = await play({ guestJoin: null, listenerJoin: 0, connected: 0 });
    conserve(absent);
    assert.equal(absent.s.guestRefundPaisa, 0);
    assert.equal(absent.s.listenerEarningPaisa, 0);
    assert.equal(absent.s.listenerPenaltyPaisa, 0);
    t.check('Guest never joins: no refund and Listener earns 0 (DECISION-003)');
  }

  // --- Listener-side lateness and early end ------------------------------------------------------------
  {
    const late = await play({ guestJoin: 0, listenerJoin: 180, connected: 1620 });
    conserve(late);
    assert.equal(late.s.listenerLateSeconds, 180);
    assert.equal(late.s.guestChargePaisa, startedMinuteChargePaisa(1620, AUDIO.customer));
    assert.equal(late.s.guestRefundPaisa, 1_500);
    t.check('Listener 3 min late while Guest waits: those 3 minutes are refunded (৳15), rest billed by started minute');
    const both = await play({ guestJoin: 120, listenerJoin: 240, connected: 1560 });
    conserve(both);
    assert.equal(both.s.outcome, 'completed');
    assert.equal(both.s.listenerLateSeconds, 120);
    assert.equal(both.s.guestRefundPaisa, 1_000);
    t.check('both late (Guest +2, Listener +4): refund counts from when the Guest was ready, 2 min = ৳10 (OPEN-02)');
    const ended = await play({ guestJoin: 0, listenerJoin: 0, endedAt: 20 * 60, cause: 'listener_or_system', connected: 1200 });
    conserve(ended);
    assert.equal(ended.s.refundedEarlyEndSeconds, 600);
    assert.equal(ended.s.guestRefundPaisa, 5_000);
    assert.equal(ended.s.listenerPenaltyPaisa, 0);
    assert.equal(ended.overview.earlyEnds.L, 1);
    t.check('Listener ends at 20 min: unused 10 min refunded, no automatic penalty, counted for Admin review (DECISION-007)');
    const mixed = await play({ guestJoin: 0, listenerJoin: 180, endedAt: 20 * 60, cause: 'time_up_or_guest', connected: 1020 });
    conserve(mixed);
    assert.equal(mixed.s.guestRefundPaisa, 1_500);
    t.check('Listener 3 min late then Guest leaves early: only the late 3 minutes are refunded (DECISION-012)');
    const tech = settleBooking({
      booking: { startsAt: 0, endsAt: 30 * M, reservedPaisa: 15_000, customerPaisa: 500, listenerPaisa: 250 },
      guestJoinedAt: 0, listenerJoinedAt: 0, endedAt: null, endCause: 'time_up_or_guest', connectedSeconds: 1710, verifiedTechnicalLossSeconds: 90,
    });
    assert.equal(tech.guestChargePaisa, 29 * 500);
    t.check('Admin-verified 90 s technical loss: Guest pays 29 started minutes, not 30 (DECISION-010)');
  }

  // --- Listener no-show, penalty, due, recovery, Admin review (spec + DECISION-002, 008, OPEN-03, OPEN-07) ---
  {
    assert.equal(BOOKING_RULES.listenerNoShowSeconds, 300);
    const edge = await play({ guestJoin: 0, listenerJoin: 299, connected: 1501 });
    assert.equal(edge.s.outcome, 'completed');
    const at5 = await play({ guestJoin: 0, listenerJoin: 300, connected: 1500 });
    assert.equal(at5.s.outcome, 'listener_no_show');
    t.check('Listener at 4:59 is late; at 5:00 it is a no-show (deadline from booked start)');

    const ns = await play({ guestJoin: 0, listenerJoin: null, connected: 0 });
    conserve(ns);
    assert.equal(ns.s.guestRefundPaisa, 15_000);
    assert.equal(ns.s.listenerPenaltyPaisa, noShowPenaltyPaisa(15_000));
    assert.equal(ns.s.listenerPenaltyPaisa, 1_500);
    assert.equal(ns.record.penaltyDuePaisa, 1_500);
    assert.equal(ns.overview.dues.L, 1_500);
    assert.equal(ns.record.review, 'pending');
    t.check('Listener no-show: Guest gets ৳150 back, Listener penalty 10% = ৳15 becomes due (no balance), Admin review pending');

    const withEarnings = await play({ guestJoin: 0, listenerJoin: null, connected: 0, earningsBefore: 240 }); // earlier session: Guest left after 4 connected minutes, Listener earned ৳10
    assert.equal(withEarnings.record.penaltyDebitPaisa, earningForSeconds(240, AUDIO.listener));
    assert.equal(withEarnings.record.penaltyDuePaisa, 1_500 - earningForSeconds(240, AUDIO.listener));
    t.check('penalty takes what the Listener balance has; only the shortfall becomes due');

    // Due recovered from the next earning.
    const { app } = ns;
    const later = await app.saveSlot('L', { startsAt: T0 + 200 * M, endsAt: T0 + 260 * M, maxDurationMinutes: 30, mode: 'audio' });
    const nb = await app.book('G9', later.id, { startsAt: later.startsAt, minutes: 30, media: 'audio' });
    await app.markJoined(nb.id, 'guest', nb.startsAt); await app.markJoined(nb.id, 'listener', nb.startsAt);
    const s2 = await app.finish(nb.id, { endedAt: null, cause: 'time_up_or_guest', connectedSeconds: 1800 });
    const rec2 = await settlementOf(app, nb.id);
    assert.equal(rec2.dueRecoveredPaisa, 1_500);
    assert.equal((await app.adminOverview()).dues.L, 0);
    assert.deepEqual(recoverDue(s2.listenerEarningPaisa, 1_500), { recoveredPaisa: 1_500, netEarningPaisa: s2.listenerEarningPaisa - 1_500, remainingDuePaisa: 0 });
    t.check('due is recovered from the Listener next earning, then cleared (DECISION-002)');
    assert.deepEqual(applyPenalty(0, 1_500), { debitPaisa: 0, duePaisa: 1_500 });
    assert.equal(noShowPenaltyPaisa(15_005), 1_501);
    t.check('penalty is 10% of the booking fee, half-up to the paisa (DECISION-008)');

    // Admin confirms one, reverses another.
    await assert.rejects(() => ns.app.adminReviewNoShow('A', ns.b.id, 'confirm', ''));
    t.check('no-show review needs a reason');
    await ns.app.adminReviewNoShow('A', ns.b.id, 'confirm', 'listener did not join, checked logs');
    assert.equal((await settlementOf(ns.app, ns.b.id)).review, 'confirmed');
    await assert.rejects(() => ns.app.adminReviewNoShow('A', ns.b.id, 'reverse', 'second review'));
    t.check('Admin confirms a no-show; a reviewed no-show cannot be reviewed again');

    const rev = withEarnings;
    // The mock keeps Listener earnings in a private map; the test reads it directly (no app API exists yet).
    const earnings = (app) => app.earnings.get('L') ?? 0;
    const earningsBefore = earnings(rev.app);
    const dueBefore = rev.overview.dues.L;
    const guestBefore = await rev.app.getBalance('G');
    await rev.app.adminReviewNoShow('A', rev.b.id, 'reverse', 'network outage on listener side, verified');
    const after = await rev.app.adminOverview();
    assert.equal(after.dues.L, dueBefore - rev.record.penaltyDuePaisa);
    assert.equal(after.dues.L, 0);
    assert.equal(earnings(rev.app), earningsBefore + rev.record.penaltyDebitPaisa);
    assert.equal(await rev.app.getBalance('G'), guestBefore);
    assert.ok(after.audit.some((a) => a.action === 'booking.no_show_reverse' && a.reason.includes('verified')));
    t.check('Admin reverses a no-show: deducted penalty returned, unpaid due cancelled, Guest keeps the refund, audit written (OPEN-07)');

    await t.knownIssue('reversing a no-show also returns penalty already recovered from later earnings (OPEN-07)', async () => {
      // No-show with no balance -> ৳15 due. Next session earns ৳10, all taken for the due (৳5 left).
      // Admin then reverses the no-show. "Deducted penalty returned" should give the Listener the ৳10 back.
      const r = await play({ guestJoin: 0, listenerJoin: null, connected: 0 });
      const later = await r.app.saveSlot('L', { startsAt: T0 + 200 * M, endsAt: T0 + 260 * M, maxDurationMinutes: 30, mode: 'audio' });
      const nb = await r.app.book('G9', later.id, { startsAt: later.startsAt, minutes: 10, media: 'audio' });
      await r.app.markJoined(nb.id, 'guest', nb.startsAt); await r.app.markJoined(nb.id, 'listener', nb.startsAt);
      await r.app.finish(nb.id, { endedAt: nb.startsAt + 4 * M, cause: 'time_up_or_guest', connectedSeconds: 240 });
      assert.equal((await r.app.adminOverview()).dues.L, 500);
      assert.equal(earnings(r.app), 0);
      await r.app.adminReviewNoShow('A', r.b.id, 'reverse', 'network outage on listener side, verified');
      assert.equal((await r.app.adminOverview()).dues.L, 0);
      assert.equal(earnings(r.app), 1_000, 'Listener should get back the ৳10 that was recovered for this penalty');
    });

    const none = await play({ guestJoin: null, listenerJoin: null, connected: 0 });
    conserve(none);
    assert.equal(none.s.outcome, 'both_no_show');
    assert.equal(none.s.guestRefundPaisa, 0);
    assert.equal(none.s.listenerEarningPaisa, 0);
    assert.equal(none.s.listenerPenaltyPaisa, 1_500);
    assert.equal(none.s.platformPaisa, 15_000);
    t.check('neither joins: Guest no refund, Listener no pay, 10% penalty to the platform (OPEN-03)');
  }

  // --- Extension -------------------------------------------------------------------------------------------
  {
    const { clock, app, slot } = await world();
    const b = await bookAt(app, slot, 'G', 0, 30);
    await app.markJoined(b.id, 'guest', b.startsAt); await app.markJoined(b.id, 'listener', b.startsAt);
    clock.now = b.endsAt - 3 * M;
    await assert.rejects(() => app.extend('G', b.id));
    clock.now = b.endsAt - 2 * M;
    const balance = await app.getBalance('G');
    const ext = await app.extend('G', b.id);
    assert.equal(ext.endsAt, b.endsAt + 10 * M);
    assert.equal(await app.getBalance('G'), balance - 5_000);
    t.check('extension is offered only in the last 2 minutes; +10 min reserves ৳50 more');
    await app.book('G2', slot.id, { startsAt: ext.endsAt + 5 * M, minutes: 10, media: 'audio' });
    clock.now = ext.endsAt - M;
    await assert.rejects(() => app.extend('G', b.id), /পরের বুকিং/);
    t.check('no extension when the Listener has the next booking');
    await assert.rejects(() => app.extend('G-other', b.id));
    t.check('only the booking Guest can extend');
  }

  // --- Same arithmetic as the live database ----------------------------------------------------------------
  {
    const seconds = [0, 1, 29, 30, 59, 60, 61, 119, 120, 121, 1799, 1800];
    const db = (await w.rows('SELECT s, ((s * $1::bigint) + 30) / 60 AS earning FROM unnest($2::int[]) s', [AUDIO.listener, seconds]));
    for (const { s, earning } of db) assert.equal(earningForSeconds(s, AUDIO.listener), Number(earning), `earning at ${s}s`);
    t.check('booking per-second Listener pay uses the same rounding as live cash_close ((s × rate + 30) / 60)');
  }

  // Booking backend must stay off in the database until the owner approves it.
  const flag = await w.one("SELECT enabled, locked_off FROM growth.feature_flags WHERE key='calls.scheduled_bookings'");
  assert.deepEqual(flag, { enabled: false, locked_off: true });
  t.check('server flag calls.scheduled_bookings is OFF and locked: booking stays mock-only');
  return t.count;
}
