// Journey 4: Booking Slots v1 against the real sandbox booking backend
// (supabase/sandbox/migrations/20261216010000_booking_backend.sql), as signed-in Guest, Listener and Admin.
//
// Money goes through the live ledger (support_private.cash_post) so the global "wallet == ledger" check covers it.
// Every DB settlement is also compared with settleBooking() from packages/shared-core/src/booking.ts, so the apps'
// preview arithmetic and the server stay the same.
//
// Decisions covered (TASKS/booking-slots-v1-decisions.md in this repo, which points at the approved
// gkpagla/kotha-bolar-platform@a1ff656 TASKS/booking-slots-v1-decisions.md):
// BOOKING-DECISION-001..012, BOOKING-OPEN-02, OPEN-03, OPEN-07.
import assert from 'node:assert/strict';
import {
  settleBooking, earningForSeconds, noShowPenaltyPaisa, startedMinuteChargePaisa, sessionPhase, dueReminder,
} from '@opurnota/shared-core';

const M = 60_000;
const S = 1_000;
const T0 = Date.parse('2026-12-20T03:00:00Z'); // 09:00 Dhaka, a few days after "today" so slots are in the future
const iso = (ms) => new Date(ms).toISOString();

export default async function booking(w) {
  const t = w.counter('booking');
  const { client, account, as, one, rows, wallet } = w;
  const audio = await w.rate('audio');
  const video = await w.rate('video');
  const A = { customer: audio.customer_paisa, listener: audio.listener_paisa };
  const V = { customer: video.customer_paisa, listener: video.listener_paisa };

  // --- Test clock: the backend reads time only from booking_private.now(). -------------------------------
  await client.query('CREATE TABLE booking_private.test_clock(at timestamptz)');
  await client.query('INSERT INTO booking_private.test_clock VALUES ($1)', [iso(T0)]);
  await client.query(`CREATE OR REPLACE FUNCTION booking_private.now() RETURNS timestamptz LANGUAGE sql VOLATILE SET search_path TO ''
    AS $$ SELECT coalesce((SELECT at FROM booking_private.test_clock), clock_timestamp()) $$`);
  const at = (ms) => client.query('UPDATE booking_private.test_clock SET at=$1', [iso(ms)]);

  const call = async (user, fn, args = []) => {
    const ph = args.map((_, i) => `$${i + 1}`).join(',');
    return as(user, (c) => c.query(`SELECT public.${fn}(${ph}) AS r`, args).then((r) => r.rows[0].r));
  };
  const sweep = async () => {
    await client.query("SELECT set_config('request.jwt.claims',$1,false)", [JSON.stringify({ role: 'service_role' })]);
    return (await client.query('SELECT public.booking_sweep() r')).rows[0].r;
  };
  const settlement = (id) => one('SELECT * FROM booking.settlements WHERE booking_id=$1', [id]);
  const openDue = async (l) => Number((await one("SELECT coalesce(sum(remaining_paisa),0) d FROM booking.dues WHERE listener_id=$1 AND status='open'", [l])).d);

  // --- Gate: the flag is locked OFF, so the apps cannot use any of it. -----------------------------------------
  const gateGuest = await account('a', { balance: 100_000 });
  const gateListener = await account('b');
  await at(T0);
  await assert.rejects(() => call(gateListener, 'booking_save_slot', [null, iso(T0 + 60 * M), iso(T0 + 120 * M), 30, 'audio']), w.msg('feature_off:calls.scheduled_bookings'));
  await assert.rejects(() => call(gateGuest, 'booking_slots', [null]), w.msg('feature_off'));
  t.check('flag calls.scheduled_bookings OFF: Listener cannot publish and Guest cannot browse');
  await w.asAnon((c) => assert.rejects(() => c.query('SELECT public.booking_rates()'), w.code('42501')));
  t.check('signed-out callers cannot reach booking RPCs');

  await w.simulateApprovedFlag('calls.scheduled_bookings', true);
  try {
    /** Fresh Listener with one slot 10:00-12:00 Dhaka (audio + video, max 60 min) and a funded Guest. */
    async function scene({ guestBalance = 100_000, listenerBalance = 0 } = {}) {
      await at(T0);
      const L = await account('b', { balance: listenerBalance });
      const G = await account('a', { balance: guestBalance });
      const slot = await call(L, 'booking_save_slot', [null, iso(T0 + 60 * M), iso(T0 + 180 * M), 60, 'audio_video']);
      return { L, G, slot };
    }
    const book = (G, slot, offsetMin, minutes, media = 'audio') =>
      call(G, 'booking_book', [slot.id, iso(slot.startsAt + offsetMin * M), minutes, media]);

    /**
     * Play a session with server heartbeats every 15 s. Offsets are seconds from the booked start; null = never.
     * endBy: 'guest' | 'listener' ends the session at endAt; otherwise the server settles at the booked end.
     */
    async function play(sc, b, { guestJoin = 0, listenerJoin = 0, endBy = null, endAt = null, listenerLeave = null }) {
      const startS = b.startsAt;
      const totalS = (b.endsAt - b.startsAt) / S;
      const stop = endBy ? endAt : totalS;
      const ticks = new Set();
      for (let s = 0; s < stop; s += 15) ticks.add(s);
      for (const x of [guestJoin, listenerJoin]) if (x !== null && x < stop) ticks.add(x);
      let settled = null;
      for (const s of [...ticks].sort((a, b2) => a - b2)) {
        await at(startS + s * S);
        if (guestJoin !== null && s >= guestJoin) {
          const r = await call(sc.G, 'booking_heartbeat', [b.id]);
          settled ??= r.settlement;
        }
        if (settled) break;
        if (listenerJoin !== null && s >= listenerJoin && (listenerLeave === null || s < listenerLeave)) {
          const r = await call(sc.L, 'booking_heartbeat', [b.id]);
          settled ??= r.settlement;
        }
        if (settled) break;
      }
      if (!settled) {
        await at(startS + stop * S);
        if (endBy) settled = await call(endBy === 'guest' ? sc.G : sc.L, 'booking_end', [b.id]);
        else { await sweep(); settled = (await call(sc.G, 'booking_my_bookings')).find((x) => x.id === b.id).settlement; }
      }
      const row = await one('SELECT * FROM booking.bookings WHERE id=$1', [b.id]);
      return { settled, row, rec: await settlement(b.id) };
    }

    /** The server result must equal the shared-core preview for the same facts. */
    const sameAsCore = (r, b) => {
      const ms = (v) => (v === null ? null : new Date(v).getTime());
      const core = settleBooking({
        booking: { startsAt: b.startsAt, endsAt: b.endsAt, reservedPaisa: b.reservedPaisa, customerPaisa: b.customerPaisa, listenerPaisa: b.listenerPaisa },
        guestJoinedAt: ms(r.row.guest_joined_at), listenerJoinedAt: ms(r.row.listener_joined_at),
        endedAt: r.row.end_cause === 'listener_or_system' ? ms(r.row.ended_at) : null,
        endCause: r.row.end_cause, connectedSeconds: r.rec.connected_seconds,
      });
      for (const k of ['outcome', 'guestChargePaisa', 'guestRefundPaisa', 'listenerEarningPaisa', 'listenerPenaltyPaisa', 'platformPaisa', 'listenerLateSeconds']) {
        assert.equal(r.settled[k], core[k], `server ${k} = shared-core ${k}`);
      }
    };

    // --- Listener publishes free time -------------------------------------------------------------------------
    {
      const { L, G, slot } = await scene();
      await assert.rejects(() => call(L, 'booking_save_slot', [null, iso(T0 + 10 * M), iso(T0 + 19 * M), 10, 'audio']), w.msg('Slot must be at least 10'));
      await assert.rejects(() => call(L, 'booking_save_slot', [null, iso(T0 - M), iso(T0 + 30 * M), 10, 'audio']), w.msg('Slot in the past'));
      await assert.rejects(() => call(L, 'booking_save_slot', [null, iso(slot.startsAt + 30 * M), iso(slot.endsAt + 30 * M), 30, 'audio']), w.msg('Overlaps'));
      await assert.rejects(() => call(L, 'booking_save_slot', [null, iso(T0 + 300 * M), iso(T0 + 320 * M), 30, 'audio']), w.msg('Max duration longer'));
      t.check('Listener slot: under 10 min, past, overlapping or max longer than slot is refused by the server');
      await assert.rejects(() => call(G, 'booking_save_slot', [null, iso(T0 + 300 * M), iso(T0 + 360 * M), 30, 'audio']), w.msg('Listener account required'));
      t.check('a Guest cannot publish slots');
      const listed = await call(G, 'booking_slots', [L]);
      assert.equal(listed.length, 1);
      assert.equal(listed[0].mode, 'audio_video');
      assert.equal(listed[0].maxDurationMinutes, 60);
      assert.deepEqual(listed[0].taken, []);
      t.check('Listener publishes a slot (audio + video, max 60 min) and Guests can list it');
      const rates = await call(G, 'booking_rates');
      assert.deepEqual(rates, [{ media: 'audio', customerPaisa: A.customer, listenerPaisa: A.listener }, { media: 'video', customerPaisa: V.customer, listenerPaisa: V.listener }]);
      t.check('rates come from the Admin-configured cash_rates (taka/paisa, DECISION-008)');
      const edited = await call(L, 'booking_save_slot', [slot.id, iso(slot.startsAt), iso(slot.endsAt + 30 * M), 60, 'audio_video']);
      assert.equal(edited.endsAt, slot.endsAt + 30 * M);
      const other = await account('b');
      await assert.rejects(() => call(other, 'booking_save_slot', [slot.id, iso(slot.startsAt), iso(slot.endsAt), 30, 'audio']), w.msg('Slot not found'));
      t.check('Listener edits own slot; another Listener cannot edit it');
    }

    // --- Guest books; rules at booking time ---------------------------------------------------------------------
    {
      const { L, G, slot } = await scene();
      const before = await wallet(G);
      await assert.rejects(() => book(G, slot, 0, 9), w.msg('Minimum booking is 10'));
      t.check('minimum booking is 10 minutes');
      await assert.rejects(() => book(G, slot, 0, 61), w.msg('Longer than this slot'));
      t.check('booking longer than the slot maximum is refused');
      const b = await book(G, slot, 0, 30);
      assert.equal(b.reservedPaisa, 30 * A.customer);
      assert.equal(await wallet(G), before - 30 * A.customer);
      const ledger = await one("SELECT kind, paisa FROM public.cash_ledger WHERE source=$1 AND kind='charge'", [b.id]);
      assert.deepEqual(ledger, { kind: 'charge', paisa: String(-30 * A.customer) });
      t.check('30-minute audio booking debits the Guest wallet at booking time through the live ledger');
      const G2 = await account('a', { balance: 100_000 });
      await assert.rejects(() => call(G2, 'booking_book', [slot.id, iso(slot.startsAt + 30 * M + 30 * S), 10, 'audio']), w.msg('Listener has another booking'));
      t.check('another booking inside the 1-minute buffer is refused');
      const next = await call(G2, 'booking_book', [slot.id, iso(slot.startsAt + 35 * M), 10, 'video']);
      assert.equal(next.reservedPaisa, 10 * V.customer);
      t.check('next booking after the buffer works; video uses the video rate in an audio+video slot');
      const seen = (await call(G2, 'booking_slots', [L]))[0];
      assert.deepEqual(seen.taken.map((x) => [x.startsAt, x.endsAt]), [[b.startsAt, b.endsAt], [next.startsAt, next.endsAt]]);
      assert.ok(!JSON.stringify(seen).includes(G), 'other Guests are not exposed');
      t.check('Guests see booked windows (to compute free time) but never who booked them');
      await assert.rejects(() => book(G, slot, 25, 10), w.msg('Listener has another booking'));
      await assert.rejects(() => call(G, 'booking_book', [slot.id, iso(T0 + 30 * S), 10, 'audio']), w.msg('Start at least 1 minute'));
      t.check('overlaps and too-soon starts are refused');
      const audioOnly = await call(L, 'booking_save_slot', [null, iso(T0 + 300 * M), iso(T0 + 360 * M), 30, 'audio']);
      await assert.rejects(() => call(G, 'booking_book', [audioOnly.id, iso(audioOnly.startsAt), 10, 'video']), w.msg('Audio only slot'));
      t.check('video cannot be booked in an audio-only slot');
      const poor = await account('a', { balance: 9 * A.customer });
      await assert.rejects(() => book(poor, slot, 60, 10), w.msg('Insufficient balance'));
      assert.equal(await wallet(poor), 9 * A.customer);
      t.check('booking more than the balance is refused and nothing is taken');
      await assert.rejects(() => call(L, 'booking_remove_slot', [slot.id]), w.msg('Slot has bookings'));
      await assert.rejects(() => call(L, 'booking_save_slot', [slot.id, iso(slot.startsAt + 10 * M), iso(slot.endsAt), 60, 'audio_video']), w.msg('Booked time would fall outside'));
      await assert.rejects(() => call(L, 'booking_save_slot', [slot.id, iso(slot.startsAt), iso(slot.endsAt), 60, 'audio']), w.msg('Slot has a video booking'));
      t.check('Listener cannot delete a booked slot, cut booked time out, or drop video under a video booking');
      const fn = await rows("SELECT proname FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname LIKE 'booking%cancel%'");
      assert.equal(fn.length, 0);
      t.check('Guest has no cancel RPC for a confirmed booking (DECISION-001)');

      const admin = await account('admin');
      await assert.rejects(() => call(G, 'admin_booking_cancel', [b.id, 'guest tries']), w.code('42501'));
      await assert.rejects(() => call(admin, 'admin_booking_cancel', [b.id, '  ']), w.msg('Reason required'));
      const bal = await wallet(G);
      await call(admin, 'admin_booking_cancel', [b.id, 'listener family emergency, verified']);
      assert.equal(await wallet(G), bal + 30 * A.customer);
      const audit = await one("SELECT actor_id, reason, source FROM admin_core.audit_log WHERE action='booking.admin_cancel' AND target_id=$1", [b.id]);
      assert.deepEqual(audit, { actor_id: admin, reason: 'listener family emergency, verified', source: 'rpc' });
      await assert.rejects(() => call(admin, 'admin_booking_cancel', [b.id, 'again']), w.msg('Booking cannot be cancelled'));
      t.check('Admin cancel needs admin + reason, refunds in full once, and writes the admin audit log (DECISION-001)');
      await call(L, 'booking_remove_slot', [audioOnly.id]);
      assert.equal(Number((await one('SELECT count(*) n FROM booking.slots WHERE id=$1', [audioOnly.id])).n), 0);
      t.check('Listener deletes an unbooked slot');
    }

    // --- Reminders, join window, ending warning (shared-core timeline used by both apps) --------------------------
    {
      const b = { startsAt: T0 + 60 * M, endsAt: T0 + 90 * M };
      assert.equal(dueReminder(b, b.startsAt - 30 * M, []), 30 * 60);
      assert.equal(dueReminder(b, b.startsAt - 5 * M, [1800]), 5 * 60);
      assert.equal(sessionPhase(b, b.startsAt - 2 * M), 'joinable');
      assert.equal(sessionPhase(b, b.endsAt - 2 * M), 'ending_soon');
      const { G, slot } = await scene();
      const bk = await book(G, slot, 0, 30);
      await at(bk.startsAt - 3 * M);
      await assert.rejects(() => call(G, 'booking_heartbeat', [bk.id]), w.msg('Session not open yet'));
      await at(bk.startsAt - 2 * M);
      await call(G, 'booking_heartbeat', [bk.id]);
      const row = await one('SELECT guest_joined_at, status FROM booking.bookings WHERE id=$1', [bk.id]);
      assert.equal(new Date(row.guest_joined_at).getTime(), bk.startsAt);
      assert.equal(row.status, 'active');
      t.check('join opens 2 minutes early on the server; early join counts from the booked start (connection time is inside the window)');
      const stranger = await account('a', { balance: 1000 });
      await assert.rejects(() => call(stranger, 'booking_heartbeat', [bk.id]), w.msg('Booking not found'));
      t.check('only the two parties can join a booking');
    }

    // --- Normal session ------------------------------------------------------------------------------------------
    {
      const sc = await scene();
      const b = await book(sc.G, sc.slot, 0, 30);
      const r = await play(sc, b, {});
      sameAsCore(r, b);
      assert.equal(r.settled.outcome, 'completed');
      assert.equal(r.rec.connected_seconds, 1800);
      assert.equal(r.settled.guestChargePaisa, 30 * A.customer);
      assert.equal(r.settled.listenerEarningPaisa, earningForSeconds(1800, A.listener));
      assert.equal(await wallet(sc.L), earningForSeconds(1800, A.listener));
      const platform = await one("SELECT paisa FROM public.cash_ledger WHERE source=$1 AND kind='platform'", [b.id]);
      assert.equal(Number(platform.paisa), 30 * A.customer - earningForSeconds(1800, A.listener));
      t.check('on-time 30-minute session: server counts 1800 connected seconds, Listener paid per second, platform gets the rest');
      await assert.rejects(() => call(sc.G, 'booking_end', [b.id]), w.msg('Booking already settled'));
      assert.equal(await sweep().then((x) => x.settled), 0);
      assert.equal(Number((await one("SELECT count(*) n FROM public.cash_ledger WHERE source=$1", [b.id])).n), 3);
      t.check('a settled booking is never settled or paid twice (charge, earning, platform rows only)');
    }

    // --- Guest-side: early leave, late join, no-show = no refund (DECISION-003, 010) -------------------------------
    {
      let sc = await scene();
      let b = await book(sc.G, sc.slot, 0, 30);
      const early = await play(sc, b, { endBy: 'guest', endAt: 12 * 60 });
      sameAsCore(early, b);
      assert.equal(early.settled.guestRefundPaisa, 0);
      assert.equal(early.rec.connected_seconds, 720);
      assert.equal(early.settled.listenerEarningPaisa, earningForSeconds(720, A.listener));
      t.check('Guest ends at 12 min: full fee, no refund; Listener paid for 720 connected seconds');
      sc = await scene(); b = await book(sc.G, sc.slot, 0, 30);
      const late = await play(sc, b, { guestJoin: 8 * 60 });
      sameAsCore(late, b);
      assert.equal(late.settled.guestRefundPaisa, 0);
      assert.equal(late.rec.connected_seconds, 22 * 60);
      t.check('Guest joins 8 min late: full fee, no refund (DECISION-010)');
      sc = await scene(); b = await book(sc.G, sc.slot, 0, 30);
      const absent = await play(sc, b, { guestJoin: null });
      sameAsCore(absent, b);
      assert.equal(absent.settled.guestRefundPaisa, 0);
      assert.equal(absent.settled.listenerEarningPaisa, 0);
      assert.equal(absent.settled.listenerPenaltyPaisa, 0);
      t.check('Guest never joins: no refund and Listener earns 0 (DECISION-003)');
    }

    // --- Listener-side lateness and early end ------------------------------------------------------------------------
    {
      let sc = await scene(); let b = await book(sc.G, sc.slot, 0, 30);
      const late = await play(sc, b, { listenerJoin: 180 });
      sameAsCore(late, b);
      assert.equal(late.settled.listenerLateSeconds, 180);
      assert.equal(late.settled.guestChargePaisa, startedMinuteChargePaisa(1620, A.customer));
      assert.equal(late.settled.guestRefundPaisa, 3 * A.customer);
      assert.equal(late.rec.connected_seconds, 1620);
      t.check('Listener 3 min late while Guest waits: those 3 minutes are refunded, rest billed by started minute');
      sc = await scene(); b = await book(sc.G, sc.slot, 0, 30);
      const both = await play(sc, b, { guestJoin: 120, listenerJoin: 240 });
      sameAsCore(both, b);
      assert.equal(both.settled.listenerLateSeconds, 120);
      assert.equal(both.settled.guestRefundPaisa, 2 * A.customer);
      t.check('both late (Guest +2, Listener +4): refund counts from when the Guest was ready (OPEN-02)');
      sc = await scene(); b = await book(sc.G, sc.slot, 0, 30);
      const ended = await play(sc, b, { endBy: 'listener', endAt: 20 * 60 });
      sameAsCore(ended, b);
      assert.equal(ended.settled.refundedEarlyEndSeconds, 600);
      assert.equal(ended.settled.guestRefundPaisa, 10 * A.customer);
      assert.equal(ended.settled.listenerPenaltyPaisa, 0);
      assert.equal(ended.settled.listenerEndedEarly, true);
      t.check('Listener ends at 20 min: unused 10 min refunded, no automatic penalty, flagged for Admin review (DECISION-007)');
      sc = await scene(); b = await book(sc.G, sc.slot, 0, 30);
      const mixed = await play(sc, b, { listenerJoin: 180, endBy: 'guest', endAt: 20 * 60 });
      sameAsCore(mixed, b);
      assert.equal(mixed.settled.guestRefundPaisa, 3 * A.customer);
      t.check('Listener 3 min late then Guest ends early: only the late 3 minutes are refunded (DECISION-012)');
      sc = await scene(); b = await book(sc.G, sc.slot, 0, 30);
      const dropped = await play(sc, b, { listenerLeave: 25 * 60 });
      assert.equal(dropped.row.end_cause, 'listener_or_system');
      assert.equal(dropped.settled.refundedEarlyEndSeconds, 30 * 60 - (25 * 60 - 15));
      sameAsCore(dropped, b);
      t.check('Listener drops off at ~25 min while the Guest stays: treated as listener/system loss, unused time refunded');

      const admin = await account('admin');
      sc = await scene(); b = await book(sc.G, sc.slot, 0, 30);
      await play(sc, b, {});
      const g0 = await wallet(sc.G);
      await assert.rejects(() => call(admin, 'admin_booking_technical_refund', [b.id, 90, ' ']), w.msg('Reason required'));
      const tech = await call(admin, 'admin_booking_technical_refund', [b.id, 90, 'agora outage 90 s, verified']);
      const core = settleBooking({ booking: { startsAt: 0, endsAt: 30 * M, reservedPaisa: 30 * A.customer, customerPaisa: A.customer, listenerPaisa: A.listener },
        guestJoinedAt: 0, listenerJoinedAt: 0, endedAt: null, endCause: 'time_up_or_guest', connectedSeconds: 1800, verifiedTechnicalLossSeconds: 90 });
      assert.equal(tech.guestChargePaisa, core.guestChargePaisa);
      assert.equal(await wallet(sc.G), g0 + (30 * A.customer - core.guestChargePaisa));
      await assert.rejects(() => call(admin, 'admin_booking_technical_refund', [b.id, 90, 'again']), w.msg('Technical loss already applied'));
      t.check('Admin-verified 90 s technical loss: Guest refunded down to 29 started minutes, once (DECISION-010)');
    }

    // --- Listener no-show, penalty, due, recovery, Admin review (spec + DECISION-002, 008, OPEN-03, OPEN-07) -------
    {
      let sc = await scene(); let b = await book(sc.G, sc.slot, 0, 30);
      const edge = await play(sc, b, { listenerJoin: 299 });
      assert.equal(edge.settled.outcome, 'completed');
      sameAsCore(edge, b);
      sc = await scene(); b = await book(sc.G, sc.slot, 0, 30);
      await at(b.startsAt + 300 * S);
      await assert.rejects(() => call(sc.L, 'booking_heartbeat', [b.id]), w.msg('No-show deadline passed'));
      t.check('Listener at 4:59 is late; at 5:00 the server refuses the join (deadline from booked start)');

      sc = await scene(); b = await book(sc.G, sc.slot, 0, 30);
      const gBooked = await wallet(sc.G);
      const ns = await play(sc, b, { listenerJoin: null });
      sameAsCore(ns, b);
      assert.equal(ns.settled.outcome, 'listener_no_show');
      assert.equal(new Date(ns.rec.settled_at).getTime(), b.startsAt + 300 * S);
      assert.equal(await wallet(sc.G), gBooked + 30 * A.customer);
      assert.equal(ns.settled.listenerPenaltyPaisa, noShowPenaltyPaisa(30 * A.customer));
      assert.equal(Number(ns.rec.penalty_due_paisa), noShowPenaltyPaisa(30 * A.customer));
      assert.equal(await openDue(sc.L), noShowPenaltyPaisa(30 * A.customer));
      assert.equal(ns.rec.review, 'pending');
      t.check('Listener absent 5 min: settled at 5:00 with full Guest refund, 10% penalty becomes due (no balance), review pending');
      const nsL = sc.L; const nsB = b;

      sc = await scene({ listenerBalance: 1000 }); b = await book(sc.G, sc.slot, 0, 30);
      const part = await play(sc, b, { listenerJoin: null });
      assert.equal(Number(part.rec.penalty_debit_paisa), 1000);
      assert.equal(Number(part.rec.penalty_due_paisa), noShowPenaltyPaisa(30 * A.customer) - 1000);
      assert.equal(await wallet(sc.L), 0);
      t.check('penalty takes what the Listener balance has; only the shortfall becomes due');

      // Due recovered from the next booking earning.
      const penalty = noShowPenaltyPaisa(30 * A.customer);
      const later = await call(nsL, 'booking_save_slot', [null, iso(T0 + 200 * M), iso(T0 + 260 * M), 30, 'audio']);
      const G9 = await account('a', { balance: 100_000 });
      const nb = await call(G9, 'booking_book', [later.id, iso(later.startsAt), 30, 'audio']);
      const r2 = await play({ L: nsL, G: G9 }, nb, {});
      const earned = earningForSeconds(1800, A.listener);
      assert.equal(Number(r2.rec.due_recovered_paisa), Math.min(earned, penalty));
      assert.equal(await openDue(nsL), Math.max(0, penalty - earned));
      assert.equal(await wallet(nsL), earned - Math.min(earned, penalty));
      t.check('due is recovered from the Listener next booking earning (DECISION-002)');

      // Due recovered from an instant-call earning by the scheduled sweep; finish_call itself is unchanged.
      sc = await scene(); b = await book(sc.G, sc.slot, 0, 30);
      await play(sc, b, { listenerJoin: null });
      await client.query("SELECT support_private.cash_post($1,'earning',1000,$2,'কল থেকে আয়')", [sc.L, w.uuid()]);
      const swept = await sweep();
      assert.equal(swept.recoveredPaisa, 1000);
      assert.equal(await openDue(sc.L), penalty - 1000);
      assert.equal(await wallet(sc.L), 0);
      assert.equal((await sweep()).recoveredPaisa, 0);
      t.check('scheduled sweep recovers due from a new instant-call earning, each earning once (DECISION-002)');

      // Admin review.
      const admin = await account('admin');
      const guestUser = await account('a');
      await assert.rejects(() => call(guestUser, 'admin_booking_review_no_show', [nsB.id, 'confirm', 'x']), w.code('42501'));
      await assert.rejects(() => call(admin, 'admin_booking_review_no_show', [nsB.id, 'confirm', '']), w.msg('Reason required'));
      t.check('no-show review needs an admin and a reason');
      await call(admin, 'admin_booking_review_no_show', [nsB.id, 'confirm', 'listener did not join, checked logs']);
      assert.equal((await settlement(nsB.id)).review, 'confirmed');
      await assert.rejects(() => call(admin, 'admin_booking_review_no_show', [nsB.id, 'reverse', 'second review']), w.msg('No pending no-show'));
      t.check('Admin confirms a no-show; a reviewed no-show cannot be reviewed again');

      // Reverse the swept one: ৳10 already recovered from an instant earning + remaining due cancelled.
      const gBefore = await wallet(sc.G);
      const lBefore = await wallet(sc.L);
      await call(admin, 'admin_booking_review_no_show', [b.id, 'reverse', 'network outage on listener side, verified']);
      assert.equal(await openDue(sc.L), 0);
      assert.equal(await wallet(sc.L), lBefore + 1000);
      assert.equal(await wallet(sc.G), gBefore);
      assert.equal((await one("SELECT status FROM booking.dues WHERE booking_id=$1", [b.id])).status, 'cancelled');
      const aud = await one("SELECT reason FROM admin_core.audit_log WHERE action='booking.no_show_reverse' AND target_id=$1", [b.id]);
      assert.equal(aud.reason, 'network outage on listener side, verified');
      t.check('Admin reverses a no-show: recovered penalty returned, unpaid due cancelled, Guest keeps the refund, audit written (OPEN-07)');

      // Reverse with a balance debit.
      const l2 = await wallet(part.rec.listener_id);
      await call(admin, 'admin_booking_review_no_show', [part.rec.booking_id, 'reverse', 'verified app crash']);
      assert.equal(await wallet(part.rec.listener_id), l2 + 1000);
      t.check('reversal returns a penalty taken from the Listener balance');

      sc = await scene(); b = await book(sc.G, sc.slot, 0, 30);
      const gB = await wallet(sc.G);
      const none = await play(sc, b, { guestJoin: null, listenerJoin: null });
      sameAsCore(none, b);
      assert.equal(none.settled.outcome, 'both_no_show');
      assert.equal(await wallet(sc.G), gB);
      assert.equal(none.settled.listenerEarningPaisa, 0);
      assert.equal(none.settled.listenerPenaltyPaisa, penalty);
      assert.equal(none.settled.platformPaisa, 30 * A.customer);
      t.check('neither joins: Guest no refund, Listener no pay, 10% penalty to the platform (OPEN-03)');

      const ov = await call(admin, 'admin_booking_overview');
      for (const k of ['slots', 'bookings', 'settlements', 'dues', 'earlyEnds', 'audit', 'names']) assert.ok(k in ov, k);
      assert.ok(ov.settlements.some((s) => s.bookingId === b.id && s.review === 'pending'));
      assert.ok(ov.audit.some((a) => a.action === 'booking.no_show_reverse'));
      assert.equal(typeof ov.bookings[0].startsAt, 'number');
      assert.ok(ov.earlyEnds && Object.values(ov.earlyEnds).every((n) => typeof n === 'number'));
      t.check('admin_booking_overview returns the AdminBookingOverview shape the admin panel reads (epoch ms, paisa)');
      await assert.rejects(() => call(guestUser, 'admin_booking_overview'), w.code('42501'));
      t.check('non-admins cannot read the booking overview');
    }

    // --- Extension -------------------------------------------------------------------------------------------------
    {
      const sc = await scene();
      const b = await book(sc.G, sc.slot, 0, 30);
      await at(b.startsAt); await call(sc.G, 'booking_heartbeat', [b.id]); await call(sc.L, 'booking_heartbeat', [b.id]);
      await at(b.endsAt - 3 * M);
      await assert.rejects(() => call(sc.G, 'booking_extend', [b.id]), w.msg('Extension only in the last 2 minutes'));
      await at(b.endsAt - 2 * M);
      const bal = await wallet(sc.G);
      const ext = await call(sc.G, 'booking_extend', [b.id]);
      assert.equal(ext.endsAt, b.endsAt + 10 * M);
      assert.equal(ext.reservedPaisa, b.reservedPaisa + 10 * A.customer);
      assert.equal(await wallet(sc.G), bal - 10 * A.customer);
      t.check('extension only in the last 2 minutes; +10 min debits 10 more minutes');
      await assert.rejects(() => call(sc.L, 'booking_extend', [b.id]), w.msg('Guest account required'));
      const other = await account('a', { balance: 100_000 });
      await assert.rejects(() => call(other, 'booking_extend', [b.id]), w.msg('Booking not found'));
      t.check('only the booking Guest can extend');
      await call(other, 'booking_book', [sc.slot.id, iso(ext.endsAt + 5 * M), 10, 'audio']);
      await at(ext.endsAt - M);
      await assert.rejects(() => call(sc.G, 'booking_extend', [b.id]), w.msg('Listener has the next booking'));
      t.check('no extension over the Listener next confirmed booking');
    }

    // --- Sweep keeps going when one booking cannot be settled --------------------------------------------------
    {
      const a = await scene(); const ba = await book(a.G, a.slot, 0, 10);
      const c = await scene(); const bc = await book(c.G, c.slot, 0, 10);
      await client.query(`CREATE FUNCTION booking_private.test_fail() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN IF NEW.booking_id = '${ba.id}' THEN RAISE EXCEPTION 'synthetic failure'; END IF; RETURN NEW; END $$`);
      await client.query('CREATE TRIGGER test_fail BEFORE INSERT ON booking.settlements FOR EACH ROW EXECUTE FUNCTION booking_private.test_fail()');
      try {
        await at(ba.endsAt + M);
        const r = await sweep();
        assert.equal(r.failed, 1);
        assert.equal((await one('SELECT status FROM booking.bookings WHERE id=$1', [ba.id])).status, 'confirmed');
        assert.equal((await one('SELECT status FROM booking.bookings WHERE id=$1', [bc.id])).status, 'both_no_show');
        assert.equal(Number((await one("SELECT count(*) n FROM public.cash_ledger WHERE source=$1 AND kind<>'charge'", [ba.id])).n), 0);
      } finally {
        await client.query('DROP TRIGGER test_fail ON booking.settlements');
        await client.query('DROP FUNCTION booking_private.test_fail()');
      }
      assert.equal((await sweep()).settled >= 1, true);
      assert.equal((await one('SELECT status FROM booking.bookings WHERE id=$1', [ba.id])).status, 'both_no_show');
      t.check('one booking failing to settle rolls back only itself; the sweep settles the others and retries it later');
    }

    // --- Concurrency: two Guests race for the same time; one wins, money stays exact ------------------------------
    {
      const { slot } = await scene();
      const g1 = await account('a', { balance: 100_000 });
      const g2 = await account('a', { balance: 100_000 });
      const c1 = w.newClient(); const c2 = w.newClient();
      await c1.connect(); await c2.connect();
      try {
        const go = (g, c) => as(g, (cx) => cx.query('SELECT public.booking_book($1,$2,30,$3)', [slot.id, iso(slot.startsAt), 'audio']), { connection: c });
        const res = await Promise.allSettled([go(g1, c1), go(g2, c2)]);
        assert.equal(res.filter((r) => r.status === 'fulfilled').length, 1);
        assert.equal((await wallet(g1)) + (await wallet(g2)), 200_000 - 30 * A.customer);
      } finally { await c1.end(); await c2.end(); }
      t.check('two Guests booking the same time at once: exactly one booking, one debit');
    }
  } finally {
    await w.relockFlag('calls.scheduled_bookings');
    await client.query('DROP TABLE booking_private.test_clock');
    await client.query(`CREATE OR REPLACE FUNCTION booking_private.now() RETURNS timestamptz LANGUAGE sql VOLATILE SET search_path TO '' AS $$ SELECT clock_timestamp() $$`);
  }

  // --- Same arithmetic as the live database ------------------------------------------------------------------------
  {
    const seconds = [0, 1, 29, 30, 59, 60, 61, 119, 120, 121, 1799, 1800];
    const db = await rows('SELECT s, ((s * $1::bigint) + 30) / 60 AS earning FROM unnest($2::int[]) s', [A.listener, seconds]);
    for (const { s, earning } of db) assert.equal(earningForSeconds(s, A.listener), Number(earning), `earning at ${s}s`);
    t.check('booking per-second Listener pay uses the same rounding as live cash_close ((s × rate + 30) / 60)');
  }

  const flag = await one("SELECT enabled, locked_off FROM growth.feature_flags WHERE key='calls.scheduled_bookings'");
  assert.deepEqual(flag, { enabled: false, locked_off: true });
  t.check('server flag calls.scheduled_bookings is back OFF and locked after the journey');
  return t.count;
}
