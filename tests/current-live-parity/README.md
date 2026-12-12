# Isolated financial and call checks

Install with npm ci and run npm test using Node 24 on a supported platform. A PostgreSQL 17.12 binary is installed from embedded-postgres 17.12.0-beta.19. The runner binds to 127.0.0.1 port 55439, starts a dedicated local cluster, creates a fresh database, and removes that synthetic database after the run. No production connection string is accepted.

Schema reference was exported read-only from current public/support_private metadata on 2026-12-12. It includes custom SQL/plpgsql functions, tables, constraints, defaults, identity columns, indexes, views and public/private table triggers. Rates are configuration fixtures. No user data was copied. Auth users/sessions and JWT helpers are local stubs. This is not a complete Supabase schema backup. RLS policies, API grants, actual Supabase authentication and external service delivery are outside this runner's coverage. Never apply this fixture schema to production.

48 scenarios passed on real local PostgreSQL 17.12. Coverage includes both media types, 0/1/59/60/61/119/120/121-second billing, free allowance parity, call-level balancing, per-wallet ledger reconciliation, idempotent settlement, two-connection settlement races, simultaneous answers, audio/video routing, both-list Busy visibility, guest/listener/anonymous RPC authorization, and Dhaka day boundaries.

Observed current behavior marks the entire 60-second daily allowance used after partial free usage. The tests preserve that behavior. Bonus and manual credits are not assumed to be globally zero-sum. No financial rule was changed.
