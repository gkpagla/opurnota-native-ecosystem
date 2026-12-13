# Safety: rating, report, block, admin review

Source rules: GK platform rules (Guest: block/report; Listener: repeated late/no-show/early-end → Admin review;
Safety/Legal: block/report, no sexual content/harassment/blackmail/fraud/unauthorized recording; Admin: immutable audit log).

## Where it lives

| Part | File |
| --- | --- |
| Database (sandbox only) | `supabase/sandbox/migrations/20261215000000_safety_rating_report_block.sql`, `20261215000100_safety_block_instant_ring.sql` |
| Shared rules + labels | `packages/shared-core/src/safety.ts` (tests: `safety.test.js`) |
| Native UI pieces | `packages/native-ui/src/safety/` (`api.ts`, `SafetyPanels.tsx`), not yet placed in screens |
| Admin page | `apps/admin-web/app/(admin)/safety/page.tsx` (`/safety`) |
| DB tests | `tests/safety` (`npm ci && npm test`, embedded PostgreSQL, synthetic data) |

## Rules built

- **Rating**: only a Guest, only for a session that really connected (instant: `cash_dispatches` closed with `paid_seconds > 0`;
  booking: registered by the booking engine), once per session, within 7 days, 1-5 stars + optional comment (admin only).
  Public average shows only from 3 ratings. Admin can hide an abusive rating (reason + audit).
- **Report**: Guest reports Listener, Listener reports Guest. V3 categories (same list as `growth.report_details`).
  "Other" needs details. One report per pair per 24 h. Optional "also block". The report goes into the live
  `public.reports` table by a normal INSERT (live triggers still run); category/session go into `safety.report_details`.
- **Block**: either side. A blocked pair is hidden both ways in `safety_online_listeners_by_media()` (wraps the live
  listing), cannot rate, and `safety.is_blocked_pair()` is the check the booking engine must call before a booking.
  The blocked person never sees who blocked them.
- **Admin review queue**: counts reports (distinct people), low ratings (1-2★), late, no-show, early-end inside an
  Admin-set window. Defaults: 3 reports / 30 d, 3 low ratings / 30 d, 3 late / 30 d, 2 no-shows / 30 d, 3 early ends / 30 d.
  Admin reversal of a no-show (OPEN-07) voids the event so it stops counting.
- **Admin actions** (report decision, clear review, threshold, hide rating, void conduct) need a reason and write
  `admin_core.audit_log` directly. Read = `users.read`, decide = `users.manage`. Suspend/ban stays in the live user tools.

## Not done here (needs GK)

1. **Instant calls and block** (GK approved for sandbox, 2026-12-14): `20261215000100_safety_block_instant_ring.sql`
   adds one condition each to the current `cash_start_call` (no offer row, so no ring and no push, for a Listener in a
   blocked pair) and `cash_incoming` (an already ringing offer disappears after a block). It patches whatever
   definition is current (live or V3 Break), and stops if the expected text is not found. Tests prove nothing else
   changed. **Production needs GK's separate approval for this file.**
2. **Booking hooks.** When booking tables exist, the booking engine calls `safety.record_booking_session()` after a session
   and `safety.record_conduct()` for late / no-show / early-end, and refuses blocked pairs.
3. **Thresholds** above are starting defaults; Admin can change them in `/safety`.
4. Live `public.reports.status` is not changed by the new admin decision (kept in `safety.report_reviews`), so the old
   live admin page still shows those reports as open.
5. Production: nothing is applied anywhere. Production needs GK's approval for this migration.
