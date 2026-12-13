# Current task: Booking Slots v1 (native step 7)

Branch: `native/booking-slots-v1` (stacked on `native/step-6-listener-app`).
Spec: GK's Booking Slots message, 2026-12-13 (plan section 4.1). BOOKING-DECISION-001..012 and commit 0c6da26 are not in this repo yet; GK will share them. Built from the spec text alone.

## Done
- `packages/shared-core/src/booking.ts`: all booking rules as pure functions (taka/paisa only).
  - Slot validation (min 10 min, max duration, no overlap, past time, edits keep existing bookings).
  - Booking validation (min 10 min, inside slot, 1 min buffer, guest overlap, audio/video mode, balance).
  - Free windows, slot status (available, booked, active, completed, cancelled).
  - Extension offer (last 2 minutes, +10 min, only inside the listener's slot, never over another booking).
  - Session phases, reminders (30 and 5 min before), connected seconds inside the booked window.
  - Settlement: listener late = pro-rata refund; guest late/no-show/early leave = no refund; listener absent 5 min = full refund + 10% penalty; listener paid by connected seconds (live rounding).
  - Penalty due and due recovery from future earnings.
  - Browse filter by date, time, audio/video, rate (Asia/Dhaka).
- `packages/shared-core/src/booking.test.js`: 8 tests.
- `packages/native-ui/src/booking/adapter.ts`: `BookingAdapter` interface + in-memory `MockBookingAdapter` (demo data, demo balance, no live wallet). Includes admin overview, admin cancel with full refund, no-show review (confirm/reverse), audit log.
- Listener app: new "বুকিং" tab (`ListenerSlotsScreen`): create/edit/delete slots, rate display, status, booking list with countdown.
- Guest app: new "বুকিং" tab (`GuestBookingScreen`): browse + filters, book (10 min minimum), reserve, confirmation, countdown, in-app reminders, my bookings.
- Both: `BookingSessionScreen`: countdown, 2 minute warning, extension (guest), automatic end at booked end, no-show handling, settlement summary. Demo buttons stand in for the other side until native calling (step 9).
- Booking tab and session route are hidden when `EXPO_PUBLIC_APP_ENV=production`.

## Not done (blocked)
- Live adapter and additive tables/functions: need staging Supabase access (GK approval).
- Admin web screens: admin thread owns `apps/admin-web`; the adapter's admin methods and types are ready for it.
- Push reminders (needs expo-notifications + server), real joining (step 9).

## Interpretations needing owner confirmation (BOOKING-OPEN-01..10)
1. Pro-rata refunds round up in the guest's favour.
2. Listener late time counts only while the guest was already waiting (from max(start, guest join)).
3. If neither side joins, it is treated as a listener no-show (literal spec: full refund + 10% penalty).
4. Extension must fit inside the listener's published slot, with the 1 min buffer before the next booking.
5. Penalty = 10% of the reserved price including extensions, rounded to the nearest paisa.
6. Listener leaving early or a system failure refunds the unused time (from the older platform rule; the new spec is silent).
7. Admin reversing a no-show returns the penalty to the listener; the guest keeps the refund.
8. Guests cannot cancel a booking themselves; only admin cancel (full refund). Needs a rule.
9. Booking rate: separate admin-set booking rate, or reuse live `cash_rates`? Mock uses ৳5/৳2.50 audio, ৳10/৳5 video.
10. Listener earns nothing when the guest never joins (paid by connected seconds only).

## Checks
- `npm run typecheck`: pass (all workspaces).
- `npm test`: 16/16 pass.
- `expo export --platform android`: Guest and Listener apps bundle (716 modules each).
