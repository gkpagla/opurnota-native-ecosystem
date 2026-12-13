# Opurnota handoff

Current hosting verification and remaining owner-only requirements are tracked in docs/TRANSFER-VERIFICATION.md. The executable 104-check PostgreSQL suite is under tests/current-live-parity. Read its scope limitations before interpreting the results. A GitHub Actions workflow runs this isolated suite when its files change.

## Read first

Owner wants concise Banglish updates and complete relevant tests. Read targeted functions using search. Never dump lockfiles, whole migration histories or archived references into chat.

## Product decisions

Guest Android and Listener Android will be signed APKs distributed from opurnota.app and Facebook links. Admin is Next.js web plus installable PWA. iOS initially uses the web PWA. Guest role a, Listener role b. New UI/UX and additional features are welcome. Existing current live behavior, financial rules and data are authoritative. Treat local snapshots as evidence requiring verification, not automatic proof of deployed rules.

## Current development state

Native TypeScript logic layer imported on 2026-12-13 (see latest checkpoint). Screens, Expo/React Native setup and the Android project are not present yet, so no APK can be built.

Current web source is available as individual files under references/current-web/user and references/current-web/admin. An additional ZIP snapshot is under references/. Keep archives out of AI context. Supabase migrations overlap. Do not blindly replay them.

## Hosting transfer

User and Admin Workers deployed on Cloudflare. Nameservers changed, zone and HTTPS certificate active. Login, Guest registration and Admin pages returned HTTP 200 through Cloudflare. Following explicit owner authorization, the production push sender now points to https://opurnota.app/api/push with a new Vault webhook. Real-device delivery remains unverified. The existing Supabase database and financial rules are preserved. New Web Push keys are configured in Cloudflare. Existing devices require notification setup again. Runtime encryption smoke check passed.

## Safeguards

Native development uses a disposable backend and synthetic accounts. Production modifications require owner authorization for the specific task. A staging hostname sharing production Supabase is not isolated. Keep secrets out of commits, logs and AI messages. Current financial rule discrepancies and prior proposals require owner review before implementation. Never infer company identity, legal mandates, prices or free-time policies from marketing text.

## Next developer action

Import latest native source, update this checkpoint with verified changes, then build monorepo, disposable sandbox and parity tests. Keep all existing features. Plan Agora renewal, TURN refresh, native incoming calls, wallet reconciliation and admin permissions against verified current rules. Update test status and missing requirements after every step.

## Storage verification

Private GitHub repository created by owner and initial source commit pushed successfully. Manual Source backup workflow completed successfully and produced a private ZIP artifact with 30-day retention. Source, checkpoint and commits remain in the repository independently of artifact expiry. Google Drive sync is not configured. Domain registration remains at Vercel, with auto-renew enabled and expiry in December 2027. Website hosting, DNS and current push API are now Cloudflare-based. Registrar transfer eligibility and subscription billing require separate follow-up.

## Latest checkpoint — 2026-12-12

- Complete: Read this handoff before repository work.
- Complete: Verified private repository structure and GitHub connector access; push permission reported as available.
- Tests: No code or product tests run in this initialization step.
- Pending: Import the latest verified native source; review future user-supplied code/ZIP/documents into the appropriate existing folders.
- Safeguards: No secrets, live system, production data, financial rules, or business rules changed.


## Latest checkpoint — 2026-12-12 (AI Studio draft review)

- Complete: Archived the four supplied attachments under `references/incoming/ai-studio/2026-12-12/`; the empty TXT was preserved as received.
- Review: The large shell draft is an untested generator and must not be run over an existing checkout without a file-by-file diff.
- Review: It creates scaffolds, not complete Guest/Listener/Admin UI screens; native buildability is not established.
- Review: Sandbox SQL/Edge Function remains non-production evidence; production parity, RLS, rounding, push provider setup, legal identity and domain configuration require verification/approval.
- Tests: No install, typecheck, unit test, Supabase reset, EAS build, or live-system test run.
- Pending: Import reviewed source files selectively, resolve conflicts, then run disposable sandbox tests before any implementation claim.
- Safeguards: No production DB/API/DNS, financial rule, business rule, or secret changed.


## Latest checkpoint — 2026-12-12 (drafted bundle archived)

- Complete: Archived the supplied `OPURNOTA-DRAFTED-BUNDLE.md` under `references/incoming/ai-studio/2026-12-12/`.
- Tests: No implementation, install, typecheck, sandbox reset, or production check run; work paused per owner request.
- Pending: Owner review before selective source integration and verification.
- Safeguards: No live system, database, financial/business rules, or secrets changed.

## V3 batch 1
Shared task/reward foundation and three-role web preview added. Campaigns and rewards OFF. Synthetic data only. See docs/V3-IMPLEMENTATION.md for run command, coverage and pending backend/native work. No production modification.

## Web V3 batch 2
Owner clarified native APK work belongs to AI Studio. Existing Next.js user website updated with audience-specific home notice board using existing announcements, public About and Safety pages, and login links. TypeScript check passed. No deployment performed yet. No new Terms/Privacy consent or financial functionality claimed. No production data or rates modified.

## Web deployment 2026-12-13
Notice board, About/Safety pages and login links deployed to Cloudflare user Worker. Deployment 44bc40b45f5c4cc498df7e81a9fb3ced. curl verified HTTP 200 on login, about, safety and both homes. Signed-in notice display not device-verified. Python urllib received an environment-specific 403 while curl succeeded. Next batch adds register/profile safety navigation in source, not deployed yet. Existing viewport metadata warnings remain.

## Native logic layer import — 2026-12-13

- Complete: Imported the AI Studio native TypeScript logic layer from the owner-supplied ZIP: `packages/feature-flags`, `packages/native-core`, TypeScript sources in `packages/shared-core`, and `apps/guest-app`, `apps/listener-app`, `apps/admin-web`. Root npm workspaces and `tsconfig.base.json` added.
- Not imported: the ZIP's `references/current-web` (older snapshot that would remove the deployed About/Safety/notice board and contains unreviewed `studio`, call-panel and wallet changes), `bun.lock`, AI Studio metadata, screenshots and AI-generated listener portraits.
- Tests: `npm run typecheck` passed for all 6 workspaces. `npm test` (shared-core, 3 tests) passed. New workflow `native-typecheck.yml` runs both on pull requests.
- Not buildable as an APK yet: no Expo/React Native dependencies, no screens, no `android/` project, no EAS or signing setup. RPC names used by `shared-core/src/rpc.ts` exist in the production schema reference.
- Added AGENTS.md (and GEMINI.md pointer) with rules for every AI: branch + pull request instead of full-repo ZIPs.
- Safeguards: No production system, database, financial rule or secret changed.

## Native step 2: shared TypeScript core — 2026-12-13

- Complete: Corrected the shared RPC contract to the live schema: `cash_start_call` returns a dispatch id, `cash_incoming` returns a set of `cash_offers` rows (no call id or nickname), `cash_reserve_call_answer` returns reserved/held/taken/unavailable/released, `cash_confirm_call` is a repeating heartbeat returning the stop time. `NativeCallController` and the listener runtime follow this flow.
- Added `packages/shared-core/src/live-call.ts`: display-only mirrors of live call money rules (started-minute charge, per-second listener earning, free allowance, balance cap, stop time, estimate, low-balance warning, Dhaka date, connected seconds). The server stays authoritative.
- Tests: `npm run typecheck` passes for all workspaces; `npm test` 8/8 (5 new tests cover 0/1/59/60/61/119/120/121-second billing, free time, balance cap, Dhaka day boundary).
- Safeguards: No database, production, financial rule or secret changed.

## Latest checkpoint — 2026-12-14 (step 4: admin foundation)

- Complete: `apps/admin-web` is now a Next.js 16 app (light/dark Serene Mint theme, email+password+TOTP login, RBAC-filtered nav). Screens: dashboard, users/listeners + detail (suspend/verify), rates, notice board, feature flags + kill-switch (registration OTP default OFF), maintenance + terms version, audit log, staff roles. Users, rates and notices call the existing live RPCs/tables exactly as the live admin does.
- Complete: additive sandbox migration `supabase/sandbox/migrations/20261214000000_admin_foundation.sql` (schema admin_core: staff_roles, app_settings (maintenance), append-only audit_log; public RPCs admin_permissions, admin_set_app_setting, admin_staff_list, admin_set_staff_roles, admin_record_audit, admin_audit_log, app_runtime_config). Admins without a staff role keep full access (live behaviour).
- Agreed with the V3 thread: feature flags and Terms have one store, `growth.feature_flags` and `growth.policy_documents` (PR 8). Admin-web edits flags through `v3_admin_configure_feature_flag`; `app_runtime_config()` and `admin_audit_log()` read the growth tables only if they exist, so PR 7 and PR 8 merge in either order. Follow-up after both merge: growth.audit() can write into admin_core.audit_log.
- Tests: root typecheck + tests pass; `next build` passes; `tests/admin-foundation` loads the live schema reference and runs 11 checks on local PostgreSQL 17, plus 3 integration checks with PR 8's V3 migration loaded (14 pass). UI checked with screenshots against a mocked Supabase.
- Pending: booking admin screens (cancel/refund, no-show review) once PR 9's booking backend exists; apply the migration to a sandbox project and test with real admin accounts; GK decisions on 20% profit guard and OTP provider; manual credit, payout, KYC, booking, reports screens.
- Safeguards: no production DB, live function, policy, rate or secret changed. Migration is sandbox-only until GK approves it.

## Latest checkpoint — 2026-12-14 (admin rewards & referrals)

- Complete: `apps/admin-web` /rewards page (GK-approved V3 D1, D5, D6, D7, D11): reward ledger with release-ready totals, release due, reverse held; task review queue and fixed task cash reward; referral list, contribution preview and settle; reward settings. Uses PR 8 RPCs (`003_rewards_referrals_consent.sql`, `005_admin_reads.sql`). New sandbox migration `20261214010000_admin_rewards_permissions.sql` adds `rewards.read` / `rewards.manage` (owner, finance manage).
- Tests: root typecheck/tests pass, `next build` passes, `tests/admin-foundation` 12 checks (+3 with V3 loaded). UI checked with screenshots on mocked data.
- Pending: KYC approval screen (fills `growth.kyc_verified_listeners`) with the KYC step; cash/referral flags stay locked OFF until GK tests and approves.
- Safeguards: no production change. V3 RPCs check only MFA admin; the reward permissions narrow the admin panel.

## Latest checkpoint — 2026-12-14 (admin operations: bookings, KYC, payouts, wallet)

- Complete: `apps/admin-web` pages /bookings, /kyc, /payouts and Guest wallet credit on user detail. Bookings mirror PR 9's `BookingAdapter` admin methods (overview, admin cancel with full refund, no-show confirm/reverse per BOOKING-OPEN-07); booking server functions do not exist yet, so the page shows a notice and a sandbox-only in-browser demo. Payouts/deposits and wallet credit call the live `admin_cash_requests`, `admin_review_cash`, `admin_adjust_cash` unchanged, then write a client audit entry (reason mandatory).
- Complete: sandbox migration `supabase/sandbox/migrations/20261214020000_admin_operations.sql`: `admin_core.kyc_requests`, `kyc_submit` (listener, 18+), `kyc_my_status`, `admin_kyc_queue`, `admin_review_kyc`, `admin_revoke_kyc`, `admin_kyc_status`; KYC approve/revoke syncs `growth.kyc_verified_listeners` when V3 is present. New permissions bookings/kyc/payouts/wallet.adjust; `admin_record_audit` accepts cash.* and wallet.credit only with finance permission and a reason.
- Tests: root typecheck/tests pass, `next build` passes, `tests/admin-foundation` 17 checks (21 with V3 loaded). UI checked with screenshots on mocked data.
- Pending: booking backend RPCs (contract in `apps/admin-web/src/lib/bookings.ts`); KYC document photo storage; server-side "no payout without KYC" needs GK approval because it changes the live payout rule; admin reports queue comes from the safety thread.
- Safeguards: no production change, no live function/table/RLS modified.

## Latest checkpoint — 2026-12-14 (admin finance reports & settlement)

- Complete: `apps/admin-web` /reports page ("Reports & settlement", menu under Payouts): daily/monthly report (Guest spend, Guest refund, Listener earning, platform share, no-show penalty, due created/recovered, monthly gift, V3 reward cost/release, admin credit, top-up, payout requested/paid/returned, direct expense), period totals, open amounts (pending payouts, wallets, dues, held rewards), the V3 20% marketing profit view, per-Listener settlement with KYC flag, CSV export (Excel-safe, audit logged). Read-only; paid/reject stays on /payouts.
- Complete: sandbox migration `supabase/sandbox/migrations/20261216000000_finance_reports.sql`: `admin_finance_report`, `admin_finance_summary`, `admin_finance_settlement` (all SELECT only, `finance.read`), `admin_finance_log_export` (`finance.export`, writes `admin_core.audit_log`). Reads live `cash_ledger`/`cash_requests`/`cash_dispatches`/`cash_wallets`; uses `growth.*` and the booking thread's `booking.settlements/dues/due_recoveries/money_events` only when present. New permissions: owner + finance both, viewer `finance.read`.
- Tests: root typecheck/tests pass, `next build` passes, `tests/admin-foundation` 24 checks (29 with V3 loaded). UI checked with a screenshot on mocked data.
- Pending: booking session minutes are not yet in "direct expense" (booking contract has no seconds column); production apply needs GK OK.
- Safeguards: no production change, no live function/table/RLS modified, no live money written.
