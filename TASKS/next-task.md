# Next tasks

1. GK: answer BOOKING-OPEN-02, 03, 07 in `TASKS/booking-slots-v1-decisions.md` and V3 D1–D11 in `docs/decisions/v3-decisions.md` (PR 8 branch).
2. After staging Supabase approval: additive booking tables + SECURITY DEFINER functions (separate from the live wallet, finish_call and top-up), sandbox only, and a `live` BookingAdapter. Server re-checks every rule.
3. Admin thread: booking review screens in `apps/admin-web` using the adapter's admin methods (overview, cancel, no-show review, audit log).
4. Session wording (V3 terminology) across native screens.
5. Step 8: wallet/payout (KYC, due ledger shared with booking penalties).
6. Step 9: native Agora calling; replace demo join buttons; enable listener online; push reminders.
