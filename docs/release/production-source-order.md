# Native source dependency order

Derived from `supabase/staging/apply.sh` at main `0f82d1a254decfe2d37c879b4fde507c1db444cd`.
This is a source review list, NOT a production apply manifest or proof of staging execution.
The baseline, identities, prototype removal, synthetic rates and staging reruns are excluded.
Live changes and dependencies must be split as described in [production-readiness.md](production-readiness.md).

1. `supabase/sandbox/migrations/20261214000000_admin_foundation.sql`
2. `supabase/sandbox/migrations/20261214010000_admin_rewards_permissions.sql`
3. `supabase/sandbox/migrations/20261214020000_admin_operations.sql`
4. `supabase/sandbox/migrations/20261214030000_admin_security_hardening.sql`
5. `supabase/sandbox/v3/001_growth_foundation.sql`
6. `supabase/sandbox/v3/003_rewards_referrals_consent.sql`
7. `supabase/sandbox/v3/004_break_dispatch.sql`
8. `supabase/sandbox/v3/005_admin_reads.sql`
9. `supabase/sandbox/v3/006_single_audit_log.sql`
10. `supabase/sandbox/v3/007_admin_rbac.sql`
11. `supabase/sandbox/v3/008_policy_admin.sql`
12. `supabase/sandbox/v3/002_growth_grants.sql`
13. `supabase/sandbox/migrations/20261215000000_safety_rating_report_block.sql`
14. `supabase/sandbox/migrations/20261215000100_safety_block_instant_ring.sql`
15. `supabase/sandbox/migrations/20261216000000_account_guard.sql`
16. `supabase/sandbox/migrations/20261216000000_finance_reports.sql`
17. `supabase/sandbox/migrations/20261216010000_booking_backend.sql`
18. `supabase/sandbox/migrations/20261217000000_listener_payout.sql`
19. `supabase/sandbox/migrations/20261217000100_otp_global_limits.sql`
20. `supabase/sandbox/migrations/20261217000200_admin_rbac_live_rpcs.sql`
21. `supabase/sandbox/migrations/20261218000000_paid_chat.sql`
22. `supabase/sandbox/migrations/20261218000100_call_block_media.sql`
23. `supabase/sandbox/migrations/20261219000000_admin_broadcast.sql`
24. `supabase/sandbox/push/001_native_push.sql`

Never sort the complete list by date: V3 grants run after the other V3 files and before later migrations.
