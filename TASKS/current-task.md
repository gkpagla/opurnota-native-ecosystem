# Current task: Booking Slots v1 server backend (sandbox)

Branch: `claude/project-thread-ru1gi2` (base: PR 17 test suite branch).
Spec: GK Booking Slots message 2026-12-13 + approved BOOKING-DECISION-001..012, OPEN-02/03/07 (`TASKS/booking-slots-v1-decisions.md`).

## Done
- `supabase/sandbox/migrations/20261216010000_booking_backend.sql`: slot, booking, session heartbeat (server-measured connected seconds), settlement, 10% no-show penalty, due + recovery (booking earning + instant earning sweep), Admin overview/cancel/no-show review (OPEN-07)/technical refund, event log + admin audit, RLS on, SECURITY DEFINER RPC only, flag gate `calls.scheduled_bookings` (locked OFF).
- Money only via existing `support_private.cash_post` (existing ledger kinds). Live wallet, finish_call, top-up unchanged.
- `packages/native-ui/src/booking/live-adapter.ts`: `LiveBookingAdapter` (not default; mock stays until staging approval). `setBookingAdapter()` added.
- `tests/sandbox-e2e/journeys/04-booking.mjs`: real DB journey (52 checks), every settlement compared with shared-core `settleBooking()`. Old mock known issue (reversal + recovered due) fixed on the server.
- Docs: `docs/booking/backend.md` (RPC list, ledger contract, safety hooks).

## Checks
- `npm run typecheck`: pass. `npm test`: 16/16. `expo export --platform android`: Guest + Listener bundle.
- `tests/sandbox-e2e`: 252 checks pass (104 unchanged live). Also run with PR 14 + PR 15 migrations present: booking journey passes.

## Not done / blocked
- Staging/production apply: GK approval lagbe. Flag stays locked OFF.
- Screens: heartbeat every ~10 s + `tick` at countdown 0 (native thread, with step 9 calling).
- Cron for `booking_sweep()` every minute (staging setup).
