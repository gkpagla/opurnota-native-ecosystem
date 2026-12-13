# Booking Slots v1: owner decisions

## Approved (source of truth)

`gkpagla/kotha-bolar-platform` @ `a1ff656`, file `TASKS/booking-slots-v1-decisions.md`, BOOKING-DECISION-001 to 012. Read-only reference; that repository is not changed from here.

Applied in `packages/shared-core/src/booking.ts`:

| Decision | Rule used here |
|---|---|
| 001 | Guest cannot cancel a confirmed booking. Admin cancel only, full refund (mock `adminCancel`). |
| 002 | Unpaid no-show penalty becomes due and is recovered from all future listener earnings, instant calls included, by a separate due-recovery step. `finish_call` unchanged. Live part waits for step 8. |
| 003 | Guest no-show: no refund, listener earns 0. |
| 004 | No staging access yet: UI, mock, tests, typecheck and build only. No migration. |
| 005, 009 | Listener pay = listener minute rate × connected seconds / 60, half-up paisa. |
| 006, 009 | Guest charge for listener/system-caused loss: started minutes of the chargeable time, no rounding of the refund up to whole minutes. |
| 007 | Listener ends early: no automatic penalty, paid for connected time, counted for Admin review (`earlyEnds`). |
| 008 | Audio and video use the current Admin-configured regular rates. 10% penalty half-up. |
| 010 | Guest late, no-show or early leave: full booked fee, no refund. Listener/system/verified technical loss: charged by actual time. |
| 011 | The apps use taka/paisa only. The live platform money change is a separate task; nothing here touches the wallet, finish_call, top-up or balances. Admin controls rates. |
| 012 | Listener late + guest leaves early: only the listener's late time is refunded. |

## Earlier interpretations, matched

| Ref | Status |
|---|---|
| BOOKING-OPEN-01 refund rounding | Answered by 006 + 009 (half-up, started minutes). Code changed. |
| BOOKING-OPEN-02 when listener lateness starts | **Approved** by owner 2026-12-13 (below). |
| BOOKING-OPEN-03 neither side joins | **Approved** by owner 2026-12-13 (below). |
| BOOKING-OPEN-04 extension must fit inside the listener's slot | Answered by the spec ("only when next slot is free"). |
| BOOKING-OPEN-05 penalty base and rounding | Answered by 008 (10% of the booking fee, half-up). |
| BOOKING-OPEN-06 listener/system early end | Answered by 007 + 010. |
| BOOKING-OPEN-07 Admin reverses a no-show | **Approved** by owner 2026-12-13 (below). |
| BOOKING-OPEN-08 guest cancel | Answered by 001. |
| BOOKING-OPEN-09 which rate | Answered by 008. |
| BOOKING-OPEN-10 listener pay on guest no-show | Answered by 003. |

## Approved by owner on 2026-12-13 (project thread)

- **BOOKING-OPEN-02.** If both are late, the refunded listener delay counts from when the guest was ready until the listener arrives. The listener's 5-minute no-show deadline always counts from the booked start. Code: `settleBooking` (`waitingFrom`).
- **BOOKING-OPEN-03.** If neither joins: guest gets no refund, listener gets no payment, and the listener's 10% no-show penalty goes to the platform. Code: outcome `both_no_show`. "Guest joined" means the guest joined at any time during the booking.
- **BOOKING-OPEN-07.** If Admin reverses a no-show after a verified review: the deducted penalty is returned and any unpaid due is cancelled; a refund already given to the guest stays. A reason and an audit log entry are mandatory. Code: `adminReviewNoShow` in the mock adapter.

## Still open

None.
