# Next tasks

1. GK: answer the remaining V3 D1–D11 in `docs/decisions/v3-decisions.md` (PR 8 branch).
2. After staging Supabase approval: additive booking tables + SECURITY DEFINER functions (separate from the live wallet, finish_call and top-up), sandbox only, and a `live` BookingAdapter. Server re-checks every rule.
3. Admin thread: booking review screens in `apps/admin-web` using the adapter's admin methods (overview, cancel, no-show review, audit log).
4. Test the V3 app features against the sandbox once PR 8's migrations are applied there (consent, Break, categories, topic).
5. Step 8: wallet/payout (KYC, due ledger shared with booking penalties).
6. Step 9: native Agora calling; replace demo join buttons; enable listener online; push reminders.
