# Current task: Booking Slots v1 (native step 7)

Branch: `native/booking-slots-v1` (stacked on `native/step-6-listener-app`).
Spec: GK's Booking Slots message, 2026-12-13 (plan section 4.1) + approved BOOKING-DECISION-001..012 (gkpagla/kotha-bolar-platform @ a1ff656, TASKS/booking-slots-v1-decisions.md).

## Done
- `packages/shared-core/src/booking.ts`: all booking rules as pure functions (taka/paisa only).
  - Slot validation (min 10 min, max duration, no overlap, past time, edits keep existing bookings).
  - Booking validation (min 10 min, inside slot, 1 min buffer, guest overlap, audio/video mode, balance).
  - Free windows, slot status (available, booked, active, completed, cancelled).
  - Extension offer (last 2 minutes, +10 min, only inside the listener's slot, never over another booking).
  - Session phases, reminders (30 and 5 min before), connected seconds inside the booked window.
  - Settlement per DECISION-003/005-010/012: guest-caused loss = full fee; listener late, listener early end or verified technical loss = started minutes of the chargeable time; listener absent 5 min = full refund + 10% penalty (half-up); listener paid by connected seconds (half-up).
  - Penalty due and due recovery from future earnings.
  - Browse filter by date, time, audio/video, rate (Asia/Dhaka).
- `packages/shared-core/src/booking.test.js`: 8 tests.
- `packages/native-ui/src/booking/adapter.ts`: `BookingAdapter` interface + in-memory `MockBookingAdapter` (demo data, demo balance, no live wallet). Includes admin overview (incl. dues and listener early-end counts), admin cancel with full refund, no-show review (confirm/reverse), audit log.
- Listener app: new "বুকিং" tab (`ListenerSlotsScreen`): create/edit/delete slots, rate display, status, booking list with countdown.
- Guest app: new "বুকিং" tab (`GuestBookingScreen`): browse + filters, book (10 min minimum), reserve, confirmation, countdown, in-app reminders, my bookings.
- Both: `BookingSessionScreen`: countdown, 2 minute warning, extension (guest), automatic end at booked end, no-show handling, settlement summary. Demo buttons stand in for the other side until native calling (step 9).
- Booking tab and session route are hidden when `EXPO_PUBLIC_APP_ENV=production`.

## Not done (blocked)
- Live adapter and additive tables/functions: need staging Supabase access (GK approval).
- Admin web screens: admin thread owns `apps/admin-web`; the adapter's admin methods and types are ready for it.
- Push reminders (needs expo-notifications + server), real joining (step 9).

## Owner decisions
Approved BOOKING-DECISION-001..012 are applied. BOOKING-OPEN-02, 03, 07 approved by the owner on 2026-12-13 and applied. Mapping: `TASKS/booking-slots-v1-decisions.md`.

## Checks
- `npm run typecheck`: pass (all workspaces).
- `npm test`: 16/16 pass.
- `expo export --platform android`: Guest and Listener apps bundle (716 modules each).
