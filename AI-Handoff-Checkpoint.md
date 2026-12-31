# Opurnota handoff

## Group chat allowance
Added settings.manage daily Listener group quota. Pending CI and sandbox save verification after everyone_story.sql.

## Admin support message removal

Admins with `users.manage` can remove their own support replies. The RPC redacts the body and reuses the existing expiry policy. Production migration and admin deployment are pending. Shared tests passed in the existing workspace checkout. Verify the branch in CI and verify that the recipient chat hides the message on reload before deployment.

## Temporary support payment details

Admin can mark a Guest support reply as temporary payment information for 1, 2, or 5 minutes. Supabase hides expired rows from chat reads and redacts inbox previews. Admin and Guest app chat remove the message during an open conversation. Typecheck, 37 shared tests, and isolated PostgreSQL checks passed. Production migration, admin deploy, and the Guest OTA update are pending.

## Reports withdrawal link

Reports now links to App payouts for withdrawal review. The Deposit Wallet navigation remains at /payouts. Typecheck, 37 shared tests and admin route checks passed. Admin deployment pending.

## Notice visibility

Guest and Listener notice boards display announcements for 72 hours from publication, including notices already loaded when they expire. Admin history is preserved. Typecheck and 37 shared tests passed. Guest and Listener OTA publication pending.

## Deposit Wallet

The existing /payouts route now lists wallet deposits only and appears as Deposit Wallet in navigation. App payouts continues to use the shared withdrawal card and existing review APIs. Typecheck and 37 shared tests passed. Admin deployment pending.

## Shared withdrawal status tabs

App withdrawals uses one set of status tabs for both payment sources. Wallet withdrawals use a permission-checked status filter and retain their existing review actions. Typecheck, 37 shared tests and isolated PostgreSQL checks passed. Deploy the read-only RPC migration before Admin.

## Unified withdrawal page

App withdrawals shows the existing wallet withdrawal queue alongside the Listener app queue. Each uses its existing permissions, pagination, review actions and audit trail. No migration is needed. Typecheck and 37 shared tests passed. Admin deploy pending.

## Admin reason shortcuts

Added editable, action-specific reason shortcuts to 22 confirmation dialogs and the Broadcast and Referral Tree reason fields. Admins still confirm actions separately. Typecheck and 37 shared tests passed. Production deployment pending.

## Admin support read status

Full-screen support conversations save the read status after messages load. Failed saves show a retry. The inbox return button waits for confirmation of the read update. Typecheck and 37 shared tests passed. Pending Admin deployment and live browser verification.

## In-app pop-ups

Admin can edit, preview and enable the Guest free-offer alert and Listener alert independently. Both apps check on foreground and while open. Typecheck, 37 shared tests and isolated PostgreSQL role checks passed. Pending production migration, Admin deploy, app OTA updates and phone verification.

## Guest free-offer daily limit

Admin can set an optional per-Guest daily limit on a new offer. The server counts audio and video offer calls together across schedules. A capped call ends by Dhaka midnight, when a new daily allowance starts. Typecheck, 37 shared tests, and an isolated PostgreSQL migration check passed. Apply the migration before deploying Admin.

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
## Native step 1: live rules audit — 2026-12-13

- Complete: `docs/native/01-live-rules-audit.md` compares the owner's native plan and platform rules with the live web source and the 2026-12-12 schema export. Lists what is live, what is new (additive), and seven owner decisions where new rules differ from live rules (KYC before payout, mandatory adjustment reason, 20% profit guard, direct-to-listener calls, coin table removal, OTP provider, booking money rules).
- Tests: Documentation only. No code, database or production change.
- Pending: Owner decisions above; then step 2 (shared TypeScript core).

## Native step 2: shared TypeScript core — 2026-12-13

- Complete: Corrected the shared RPC contract to the live schema: `cash_start_call` returns a dispatch id, `cash_incoming` returns a set of `cash_offers` rows (no call id or nickname), `cash_reserve_call_answer` returns reserved/held/taken/unavailable/released, `cash_confirm_call` is a repeating heartbeat returning the stop time. `NativeCallController` and the listener runtime follow this flow.
- Added `packages/shared-core/src/live-call.ts`: display-only mirrors of live call money rules (started-minute charge, per-second listener earning, free allowance, balance cap, stop time, estimate, low-balance warning, Dhaka date, connected seconds). The server stays authoritative.
- Tests: `npm run typecheck` passes for all workspaces; `npm test` 8/8 (5 new tests cover 0/1/59/60/61/119/120/121-second billing, free time, balance cap, Dhaka day boundary).
- Safeguards: No database, production, financial rule or secret changed.

## Native step 3: auth, profile, security — 2026-12-13

- Complete: Expo SDK 58 / React Native 0.88 apps for Guest (`app.opurnota.guest`) and Listener (`app.opurnota.listener`) sharing `packages/native-ui`. Phone + 6-digit PIN login and registration with the live identity mapping, role-locked apps (a Listener account in the Guest app is told to use the Listener app and vice versa), profile edit (nickname, language), PIN change verified with a throwaway client, logout (listener goes offline first, live parity), About and Safety pages, light/dark Serene Mint theme, live logo as icon and splash.
- New, device-only: optional biometric/screen-lock app lock (relocks after 30 s in background). Registration now asks for 18+ and safety-guideline consent in the app (UI gate only, not stored; storing consent needs an additive table later).
- Build: `.github/workflows/android-apk.yml` runs Expo prebuild + Gradle and uploads APKs. Client values come from repository variables (`EXPO_PUBLIC_*`, sandbox by default). Without signing secrets the APK is debug-signed for testing only.
- Tests: `npm run typecheck` all workspaces pass; `npm test` 8/8; `expo export --platform android` bundles the Guest app. Not tested on a device yet.
- Not included: passkey login (needs native passkey support), OTP, international numbers (owner decisions in docs/native/01-live-rules-audit.md).
- Safeguards: No database, production, financial rule or secret changed.

## Native step 5: Guest app — 2026-12-13

- Complete: Guest app tabs Home, Wallet, Live chat, Profile, plus detailed History and Announcements. Same tables and RPCs as the live web: `cash_wallets`, `daily_free_usage`, `online_listeners_by_media`, `cash_rates`, `cash_requests`/`cash_request` (deposit request opens admin chat), `cash_ledger`, `cash_dispatches` history with ledger charges, `support_messages`/`send_support_message`/`mark_support_read`, `group_announcements`. All amounts in taka.
- New (additive, display only): listener name search, low-balance hint when today's free time is used and balance is below one minute (same rule `cash_start_call` enforces), free-time explanation next to call rates.
- Not yet: placing calls from the app (step 9, Agora native). Home shows live per-minute rates and tells guests to use the website for calls until then.
- Tests: `npm run typecheck` all workspaces pass; `expo export --platform android` bundles the Guest app. Not tested on a device or against a sandbox backend yet.
- Safeguards: No database, production, financial rule or secret changed.

## Native step 6: Listener app — 2026-12-13

- Complete: Listener app tabs Home, Wallet (withdrawal request with bKash/Nagad/Rocket, earnings history, request status), Live chat, Profile. Home follows the live /home/b page: presence status, audio/video online toggles, balance, listener rates, notice board, optional approximate work-area location (rounded to 0.01°, admin-only, same as live).
- Safety guard: the app does not let a listener go online until native call answering exists (step 9), so guests' requests are never offered to a phone that cannot answer. Going offline always works. Presence ping (25 s, foreground only) is ready for when calls are enabled.
- Not yet: Break status, photo/bio/hobby/category, KYC (need additive tables; owner decisions pending), incoming calls (step 9).
- Tests: `npm run typecheck` all workspaces pass; `expo export --platform android` bundles the Listener app. Not tested on a device or sandbox backend yet.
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

## Latest checkpoint — 2026-12-14 (admin security hardening, security review PR 21)

- Complete: sandbox migration `supabase/sandbox/migrations/20261214030000_admin_security_hardening.sql`. HIGH-1/2: `admin_wallet_credit` and `admin_review_cash_checked` wrap the unchanged live `admin_adjust_cash` / `admin_review_cash` with permission (wallet.adjust / payouts.manage), mandatory reason and audit in one transaction; admin-web now calls only these. MEDIUM-1: once any Owner staff row exists, an admin without a row gets Viewer (bootstrap stays Owner, like live). LOW-1: `admin_record_audit` requires the permission of each action; cash/wallet actions removed from it.
- Tests: `tests/admin-foundation` 19 checks (23 with V3), root typecheck/tests and `next build` pass.
- Pending (needs GK's separate OK, production grant change): revoke `authenticated` execute on live `admin_adjust_cash` / `admin_review_cash` so money moves only through the wrappers. Before applying on any project, assign GK an Owner staff row first.
- Safeguards: no live function body, table, RLS or grant changed.
## V3 backend foundation — 2026-12-14
- Complete: Sandbox-only migration `supabase/sandbox/v3/` (growth schema, flags, 13 categories, listener tags, session topics, policy consent, report categories, badges, non-cash Opportunity Centre tasks, append-only audit log). RPC contract in docs/v3/backend-foundation.md.
- Tests: `tests/v3-growth` loads the live schema reference, applies the migration, runs the unchanged 104 parity/security checks plus 90 V3 checks: 194 passed locally. New CI workflow `v3-growth-sandbox.yml`.
- Pending: Owner money decisions (reward ledger, budget, referral, wallet transfer), category dispatch, legal-reviewed Terms/Privacy/Refund, app/admin wiring.
- Safeguards: Not applied to any Supabase project. No live table, function, financial rule or data changed.

## Web V3 Session wording — 2026-12-14 (source only, not deployed)
- Complete: User website text changed from Call to Session wording (V3 section 02) in history, homes, wallet, profile, call panel, notification setup and push text; Online/Offline/Busy shown as প্রস্তুত/অপ্রস্তুত/সেশনে ব্যস্ত; 10-minute fee estimate under each Start Session button; in-session respectful-conversation reminder; V3 community policy on the Safety page. Text only: no logic, RPC, rate, billing or data change. Camera/microphone error text keeps the accurate word "কল".
- Tests: `tsc --noEmit` passed in references/current-web/user.
- Pending: Owner-approved Cloudflare deployment; admin website wording; real-device check of push text.

## V3 approved decisions built in sandbox — 2026-12-14
- Complete: `supabase/sandbox/v3/003` reward balance (held → one wallet transfer, reversal, KYC gate for referral), fixed task reward locked on accept, referral codes/claims/contribution (30-day window, referrer sessions excluded, expense and refunds subtracted), consent required 7 days after publish. `004` Break: dispatch and incoming filter (replaces live cash_start_call and cash_incoming with one added condition each).
- Tests: tests/v3-growth 245 passed (104 unchanged live + 90 V3 + 51 money/break/consent).
- Pending: Production approval for 001–004 separately; KYC step fills growth.kyc_verified_listeners; app/admin wiring.
- Safeguards: Nothing applied to any Supabase project; cash/referral flags locked OFF.

## Native step 7: Booking Slots v1 — 2026-12-13

- Complete: booking rules in `packages/shared-core/src/booking.ts` (+8 tests), mock `BookingAdapter`, Listener slot screens, Guest browse/book screens, booked session screen (countdown, 2 min warning, extension, auto end, no-show). Details and open interpretations in `TASKS/current-task.md`.
- Mock data only. The booking tab is hidden in production builds. No database, production, wallet, finish_call, top-up or secret changed.
- Tests: typecheck all workspaces, `npm test` 16/16, `expo export` bundles both apps. Not tested on a device.
- Update: settlement now follows the approved BOOKING-DECISION-001..012 (kotha-bolar-platform @ a1ff656). Guest-caused loss = full fee; listener/system loss = started-minute charge of the rest; half-up paisa. Open: BOOKING-OPEN-02, 03, 07 in `TASKS/booking-slots-v1-decisions.md`. V3 D1–D11 live in `docs/decisions/v3-decisions.md` (PR 8). Apps show taka only, no coin anywhere.

## Native: Session wording (V3) — 2026-12-13

- Complete: native screens use the V3 Session terms (SESSION_TERMINOLOGY_V3 / live web map): অডিও/ভিডিও সেশন, সেশন ইতিহাস, সেশন ফি, সেশন আয়, প্রস্তুত/অপ্রস্তুত/সেশনে ব্যস্ত, আয় উত্তোলন. Text only, no logic change. About text left as live.
- Tests: typecheck pass. Not tested on a device.

## Native step 9: Native calling (Agora) — 2026-12-13

- Complete: `packages/native-ui/src/call/` (CallProvider, AgoraSession, CallScreens). Same live RPCs, order and timers as the web call panel: guest `cash_start_call` → dispatch wait → Agora media → `cash_confirm_call` heartbeat → `cash_end_call`; listener `cash_incoming` → `cash_reserve_call_answer` → `cash_confirm_call_answer` (or `cash_answer_call` reject). Server decides all billing.
- Guest home: start audio/video session buttons at the live rate, receipt after settlement. Listener: going ready is enabled again; CallProvider follows presence, pings last_seen every 25 s on every tab, rings (vibration) and shows a full-screen incoming request.
- Session wording in all call text. No RPC, table or money rule changed. react-native-agora 4.6.4, expo-keep-awake.
- Not yet: Android lock-screen/background ringing (needs a foreground service / push), WebRTC fallback, booked-session media (needs booking server functions).
- Tests: typecheck, `npm test` 16/16, `expo export` bundles both apps. APK build in CI. Not tested on a device or sandbox backend.

## V3 admin reads, admin website wording, D9 — 2026-12-14
- Complete: `supabase/sandbox/v3/005_admin_reads.sql` (v3_admin_tasks, v3_admin_referrals, v3_admin_reward_list with release_blocked_reason). Admin website (references/current-web/admin) Call → Session wording, text only; Agora/WebRTC technical text unchanged. V3-D9: lawyer review done per GK; publishing still needs GK test + OK and GK-supplied text.
- Also: `006_single_audit_log.sql` routes growth audit entries into admin_core.audit_log when the admin foundation is present; tests/v3-growth now loads the admin foundation first.
- Security HIGH-1 (PR 21 review): `007_admin_rbac.sql` makes every V3 admin RPC check a staff permission via admin_core.require (rewards.read/manage, flags.manage, settings.manage, users.manage). Includes an identical copy of PR 13's `20261214010000_admin_rewards_permissions.sql` so the permissions exist on this branch. tests/v3-growth: 267 checks (12 new staff-role checks: viewer/support/operations cannot release or change flags, finance can release).
- Tests: tests/v3-growth 256 passed (104 unchanged live + 92 + 60); admin website tsc passed.
- Pending: GK-reviewed Terms/Privacy/Refund text; deployment of both websites after GK test.

## Native: international numbers, fingerprint/passkey login, OTP, 18+, duplicate signals — 2026-12-14 (sandbox)
- Complete: `shared-core/src/phone.ts` (BD numbers keep the exact live `01…@kothabolar.app` identity in every format; international = `00<cc><number>@kothabolar.app`, never collides). Login/Register screens: country picker, birth date (18+), OTP step when Admin switch ON, fingerprint/face quick login (Keystore, nothing new on server), passkey via Supabase passkey API (flag OFF until assetlinks + origin setup). Profile → লগইন অপশন. Sandbox migration `20261216000000_account_guard.sql` (new schema, one new BEFORE INSERT trigger on auth.users; live trigger/functions untouched) + Edge Function `registration-otp`. Docs: `docs/native/auth-passkey-international.md`.
- Tests: typecheck all workspaces, `npm test` 21/21, `tests/account-guard` 21 checks. Not tested on a device.
- Update: admin `/otp` page: Registration OTP ON/OFF + SMS provider key box (SSL Wireless, BulkSMSBD, Twilio); keys in Supabase Vault, write-only; ON only after a successful test SMS. tests/account-guard 26 checks.
- Pending: GK OK for production, passkey assetlinks/origin setup, admin web page for duplicate flags, live web OTP/birth-date step before OTP is switched ON.

## Safety: rating, report, block, admin review — 2026-12-14
- Complete: sandbox migration `supabase/sandbox/migrations/20261215000000_safety_rating_report_block.sql` (new `safety` schema, additive only), shared rules `packages/shared-core/src/safety.ts`, native UI pieces `packages/native-ui/src/safety/` (not yet placed in screens), admin page `/safety` (report queue, review queue, thresholds). Details: `docs/safety/README.md`.
- Instant-call ring: `20261215000100_safety_block_instant_ring.sql` (GK approved for sandbox) adds one block condition to cash_start_call and cash_incoming; production needs GK's separate OK.
- Tests: tests/safety 34 DB checks (incl. "no existing table/policy/function changed"), shared-core 22/22, typecheck all workspaces, admin-web `next build`.
- Pending: booking engine hooks; production approval (both safety files).

## Terms / Privacy / Refund admin editing — 2026-12-14
- Complete: sandbox `supabase/sandbox/v3/008_policy_admin.sql` (demo drafts that can never be published, `v3_public_policy` readable by anon, `v3_admin_policies`, `v3_admin_policy_version`; all admin calls need settings.manage). Admin page `/policies` ("Terms & Policies"). Website pages `/terms`, `/privacy`, `/refund` with demo fallback. See docs/v3/legal-pages.md.
- Tests: tests/v3-growth 284 passed (104 live + 106 + 74); admin-web tsc + next build; user website tsc.
- Pending: GK pastes lawyer text and publishes in admin panel; production apply of 008 and website deploy need GK OK.
- Warning: V3 `004_break_dispatch.sql` and `20261215000100_safety_block_instant_ring.sql` both replace cash_start_call/cash_incoming. Apply 004 BEFORE the safety ring file; the safety file patches whatever is current, but 004 is a full replace and would drop the block condition if applied after it.


## Latest checkpoint — 2026-12-14 (admin finance reports & settlement)

- Complete: `apps/admin-web` /reports page ("Reports & settlement", menu under Payouts): daily/monthly report (Guest spend, Guest refund, Listener earning, platform share, no-show penalty, due created/recovered, monthly gift, V3 reward cost/release, admin credit, top-up, payout requested/paid/returned, direct expense), period totals, open amounts (pending payouts, wallets, dues, held rewards), the V3 20% marketing profit view, per-Listener settlement with KYC flag, CSV export (Excel-safe, audit logged). Read-only; paid/reject stays on /payouts.
- Complete: sandbox migration `supabase/sandbox/migrations/20261216000000_finance_reports.sql`: `admin_finance_report`, `admin_finance_summary`, `admin_finance_settlement` (all SELECT only, `finance.read`), `admin_finance_log_export` (`finance.export`, writes `admin_core.audit_log`). Reads live `cash_ledger`/`cash_requests`/`cash_dispatches`/`cash_wallets`; uses `growth.*` and the booking thread's `booking.settlements/dues/due_recoveries/money_events` only when present. New permissions: owner + finance both, viewer `finance.read`.
- Tests: root typecheck/tests pass, `next build` passes, `tests/admin-foundation` 24 checks (29 with V3 loaded). UI checked with a screenshot on mocked data.
- Pending: booking session minutes are not yet in "direct expense" (booking contract has no seconds column); production apply needs GK OK.
- Safeguards: no production change, no live function/table/RLS modified, no live money written.
## V3 admin reads, admin website wording, D9 — 2026-12-14
- Complete: `supabase/sandbox/v3/005_admin_reads.sql` (v3_admin_tasks, v3_admin_referrals, v3_admin_reward_list with release_blocked_reason). Admin website (references/current-web/admin) Call → Session wording, text only; Agora/WebRTC technical text unchanged. V3-D9: lawyer review done per GK; publishing still needs GK test + OK and GK-supplied text.
- Also: `006_single_audit_log.sql` routes growth audit entries into admin_core.audit_log when the admin foundation is present; tests/v3-growth now loads the admin foundation first.
- Security HIGH-1 (PR 21 review): `007_admin_rbac.sql` makes every V3 admin RPC check a staff permission via admin_core.require (rewards.read/manage, flags.manage, settings.manage, users.manage). Includes an identical copy of PR 13's `20261214010000_admin_rewards_permissions.sql` so the permissions exist on this branch. tests/v3-growth: 267 checks (12 new staff-role checks: viewer/support/operations cannot release or change flags, finance can release).
- Tests: tests/v3-growth 256 passed (104 unchanged live + 92 + 60); admin website tsc passed.
- Pending: GK-reviewed Terms/Privacy/Refund text; deployment of both websites after GK test.
## Security review of main + open PRs 13-20 — 2026-12-14

- Complete: report in `docs/security/2026-12-14-security-review.md` (2 HIGH, 4 MEDIUM, 4 LOW). Small fixes in this branch: admin-web security headers (no framing, nosniff, no-referrer, HSTS), `android.allowBackup: false` in both apps.
- Pending: server-side admin RBAC on V3 money RPCs and live wallet/cash RPCs (needs GK prod OK for live grants), atomic wallet-credit audit, lock-screen scope, SecureStore session, APK signing only from main.
- No database, production, money rule or secret changed.
## APK release pipeline — 2026-12-14

- Complete: `android-release.yml` builds signed Guest/Listener APKs from tags (`guest-v1.0.0-beta.1`, `listener-v1.0.0`) or a manual run on main; signing secrets live only in the `beta`/`production` GitHub environments (GK approval). Checks signature, versionCode, beta never on production server; publishes GitHub Release (+ optional public S3/R2 bucket) with `latest.json`. Beta = own package id `.beta`. `android-apk.yml` PR builds are now always debug-signed (no secrets). `ota-update.yml` + expo-updates (runtimeVersion = app version, channel header). In-app new-version card / forced-update screen (`native-ui/src/app-update.tsx`). Download page design `apps/download-page/` (not deployed). Guide: `docs/release/README.md`.
- Tests: typecheck all workspaces, `npm test` (+4 release tests), `expo config`/`prebuild` check of versionCode/package, `expo export` guest bundle, actionlint. No real signed build yet (needs GK's keystore secrets).
- Pending: GK creates keystore + environments; choose public APK storage (R2 suggested) and deploy download page (separate approval); EAS projects for OTA.
## Step 10 prep: sandbox end-to-end journeys — 2026-12-14

- Complete: `tests/sandbox-e2e` builds one local PostgreSQL (live schema reference + admin foundation + V3 001/003/004/002 + live security) and runs the unchanged 104 live checks, then 7 journeys with synthetic accounts: registration/18+ consent, wallet top-up/withdrawal, instant session (app preview vs server ledger), Booking Slots v1 via the mock adapter (DECISION-001..012, OPEN-02/03/07), money flags locked OFF, RBAC/audit log, V3 reward/referral (simulated approval, sandbox only). CI: `.github/workflows/sandbox-e2e.yml`. Manual phone list: `docs/testing/phone-test-checklist.md`.
- Tests: 237 checks passed locally (Node 22). No app or business code changed.
- Known issues (printed as KNOWN-ISSUE, suite stays green, `E2E_STRICT=1` fails them): no-show reversal does not return penalty already recovered from later earnings (mock adapter); client flag registry defaults ON for 3 flags the server has OFF; live `admin_adjust_cash` accepts a blank reason.
- Pending: re-run booking scenarios against the live booking adapter once it exists; staging Supabase run.

## Booking Slots v1 server backend (sandbox) — 2026-12-14

- Complete: `supabase/sandbox/migrations/20261216010000_booking_backend.sql` (new schemas `booking`, `booking_private`; `public.booking_*` + `public.admin_booking_*` RPCs) per BOOKING-DECISION-001..012 + OPEN-02/03/07. Money via existing `cash_post` only; flag `calls.scheduled_bookings` locked OFF gates the apps. `LiveBookingAdapter` added (not default). Docs `docs/booking/backend.md`.
- Tests: sandbox-e2e 252 passed (booking journey now real DB, 52 checks, matches shared-core); typecheck; npm test 16/16; expo export both apps.
- Pending: GK approval for staging apply; screen wiring (heartbeat/tick); booking_sweep cron.
## Native: V3 features in the apps — 2026-12-13

- Complete: `packages/native-ui/src/v3.tsx` (V3Provider: server flags via `v3_feature_flags`, categories, Bangla error map) and `v3-screens.tsx`:
  - Consent gate (D10): `v3_consent_required` → policy text → 18+ checkbox → `v3_accept_policy`, before the app.
  - Listener Break (D3): `v3_set_break` / `v3_my_break`; heartbeat keeps running, the server filters requests.
  - Listener categories editor (`v3_set_my_categories`), guest category filter + tags (`v3_listener_tags`), "বিরতিতে" badge (`v3_listeners_on_break`).
  - Session topic (D2): guest picks while the request is out (`v3_set_session_topic`), listener sees it on the incoming screen (`v3_session_topic`).
  - Rewards card (D1/D11, `v3_my_rewards`, `v3_my_referral_code`) and guest referral claim (D5, `v3_claim_referral`): only shown when the server turns the (now locked-off) cash/referral flags on.
- Safety: on a backend without the V3 RPCs (production today) every V3 part stays hidden. No live table or function is called differently.
- Tests: typecheck, `npm test` 16/16, `expo export` both apps. Not tested against the sandbox yet.

## Native step 8: Wallet/payout (mock) — 2026-12-13

- Complete: `packages/shared-core/src/payout.ts` (+2 tests): KYC gate, ৳100 minimum, due kept back, NID / bKash-Nagad number / bank account checks. `packages/native-ui/src/payout/`: mock `PayoutAdapter`, `KycScreen` (NID number, name, date of birth 18+, NID front/back + selfie), `PayoutScreen` (bKash/Nagad/bank accounts, request gated on KYC, due shown and kept back, history), `ListenerProfileEditor` (photo, bio without phone/link/email, hobbies; admin review). Sandbox builds only, reached from the listener Profile tab.
- Live Wallet tab (deposit via admin chat, live withdrawal request) is unchanged. Guest top-up stays the live flow.
- Needs staging: live adapter, KYC/payout/profile tables + storage bucket, admin review.
- Tests: typecheck, `npm test` 18/18, listener `expo export`.

## Native: Listener ringing like a phone call — 2026-12-13

- Complete: `packages/call-native` (local Expo module, Kotlin): FCM service, foreground `phoneCall` service with CallStyle Answer/Decline + full-screen intent, lock-screen `IncomingCallActivity`, looping ringtone + vibration, pending answer/decline handed to JS. `native-ui`: push token register/unregister (`native_push_register`/`native_push_unregister`), in-app ringing via the module, pending action answered through the live RPCs, ring-readiness card (notification, full-screen, battery, OEM autostart).
- Server (sandbox only): `supabase/sandbox/push/001_native_push.sql` (devices table, trigger on `cash_offers`, one extra branch in `presence_reachable`) + Edge Function `supabase/functions/native-push` (FCM v1 HIGH priority data). Production needs owner OK.
- CI: listener APK gets `google-services.json` from secret `LISTENER_GOOGLE_SERVICES_JSON_BASE64` when set; without it the app still builds and rings in-app only.
- Docs + phone test checklist: `docs/native/incoming-ringing.md`.
- Tests: typecheck, `npm test` 18/18, `tests/native-push` 5 checks on embedded Postgres, `expo export` both apps. Not tested on a device.

## Native: Guest/Listener UI redesign (side menu) — 2026-12-14

- Visual/navigation only. No change to data loads, RPCs, billing, wallet, call or flag logic.
- `packages/native-ui/src/shell/Drawer.tsx`: left side menu like the admin panel sidebar (Deep Ocean panel; Home, Booking, Wallet, History, Notice board, Listener profile/KYC/payout in sandbox, Profile, Live chat, Safety, About, sign out). Replaces the bottom tab bar. Same sandbox-only gates as before.
- `nav.tsx`: drawer state (`hasDrawer`, `openDrawer`, `closeDrawer`, Android back closes the menu first), `useOptionalNav`. `ui.tsx`: menu button in every page header, `Canopy`, `Dock`, `Tile`, `IconTile`, `SectionTitle`, `StatusPill`; dark-mode fixes for heading colour and outline buttons. `theme.ts`: new tokens only.
- Guest home: curved canopy with balance + 60 s free-time ring (`shell/FreeRing.tsx`), call dock overlapping it, listener portrait cards with a profile bottom sheet (info only; sessions still start from the dock buttons). Listener home: canopy with balance + status, session dock with the same audio/video toggles.
- Tests: typecheck, `npm test` 18/18, `expo export` web + android for both apps, light/dark screenshots with the preview mock.
- Security review fixes (PR 21 MEDIUM-2/3, LOW-2): while the phone is locked only the session screen or an opaque "unlock" cover shows (never tabs/wallet), over-lock cap 2 h and off as soon as the session ends; Supabase session stored in expo-secure-store (chunked, old AsyncStorage session moved once); `native_push_register` cannot take a token from another signed-in account; KYC live adapter must not cache full NID/images (comment in payout adapter). `tests/native-push` 6 checks.

## Firebase for Listener ringing — 2026-12-14

- Firebase project `opurnota-5a2bd` has Android apps `app.opurnota.guest`, `app.opurnota.listener` and both `.beta` ids; one `google-services.json` covers all 4 (kept out of git, owner holds it).
- `android-release.yml`: signed Listener builds (beta + production) now write `google-services.json` from secret `LISTENER_GOOGLE_SERVICES_JSON_BASE64` before prebuild, and stop with an error if it is missing (a signed Listener APK must ring with the app closed). Guest builds unchanged.
- Pending: owner sets the GitHub secret; on staging only: `FCM_SERVICE_ACCOUNT_JSON` + `NATIVE_PUSH_SECRET` function secrets, deploy `native-push`, vault `opurnota_native_push_url` / `opurnota_native_push_secret` (SQL itself is applied by `supabase/staging/apply.sh`).
- Tests: workflow YAML parses; no app code changed.

## Native: Terms / Privacy / Refund screens — 2026-12-14

- Complete: `PolicyScreen` (route `policy`, doc terms/privacy/refund) reads admin-published text from `public.v3_public_policy` (no login needed); falls back to the bundled demo text (`packages/native-ui/src/policy-text.ts`, same as the website) with a "ডেমো লেখা" notice. Links in the drawer, About screen and login/register footer. Consent flow unchanged.
- Tests: typecheck, `npm test`, guest `expo export`.

## Staging test APK workflow — 2026-12-14

- Complete: `android-preview.yml`: tag `preview-N` builds debug-signed Guest + Listener beta-channel APKs (version 0.9.N) against staging Supabase `pvizxlcggtmvzicrrjev` and publishes a GitHub pre-release. No signing secret used. Listener gets Firebase config only if repo secret `LISTENER_GOOGLE_SERVICES_JSON_BASE64` exists.
- Tests: actionlint. Pending: signed beta via android-release.yml once GK sets environment secrets.

## Native step 10: apps wired to staging — 2026-12-14

- Complete: in sandbox builds, when the server flag `calls.scheduled_bookings` is ON the apps switch to `LiveBookingAdapter` and `StagingPayoutAdapter` (KYC via `kyc_submit`/`kyc_my_status`, only last 4 NID digits, no photos); OFF or production = demo adapters. Screens remount on switch. Payout accounts/requests stay on the phone (no server functions yet).
- Staging RPC check: all app RPCs exist with matching args except `v3_public_policy` (app falls back). Test plan: `docs/native/10-staging-test.md`.
- Tests: typecheck, `npm test`, `expo export` both apps.

## OTA on own Cloudflare server (no Expo EAS) — 2026-12-15

- `services/ota-server`: Cloudflare Worker `opurnota-ota` + R2 bucket `opurnota-ota`, expo-updates protocol v1 (`/manifest/<guest|listener>`, `/assets/<sha256>`, `/health`). Holds no secret; serves manifests exactly as signed at publish time.
- Code signing: certificate `scripts/ota/code-signing-certificate.pem` is baked into APKs (rsa-v1_5-sha256, keyid main); private key only as GitHub env secret `OTA_CODE_SIGNING_PRIVATE_KEY`. Unsigned updates are rejected by the app.
- `scripts/release/expo-release-config.js`: OTA on when `OTA_UPDATES_URL` is set (replaces EAS project id); runtimeVersion = app version string. `android-release.yml` passes `OTA_UPDATES_URL`.
- `.github/workflows/ota-update.yml` rewritten: publish / rollback-previous / rollback-to-apk / republish-id, history in R2. `.github/workflows/ota-server.yml`: tests on PR, deploy on main (production approval).
- Tests: `node --test services/ota-server/test/*.test.mjs` 5/5 (publish→Worker→signature verify, rollbacks, request validation), `wrangler deploy --dry-run` bundles. Not tested on a phone yet.
- Pending (owner): enable R2 + bucket, API token, GitHub secrets/vars (docs/release/README.md section 6), then a new APK built with `OTA_UPDATES_URL` set.

## Native: rating / report / block in apps (sandbox only) — 2026-12-15
- Wires PR 15 safety backend into Guest/Listener apps. Only when `config.environment !== 'production'` (same gate as booking); production builds unchanged.
- Guest home list uses `safety_online_listeners_by_media` (hides block pairs), falls back to live `online_listeners_by_media` if the RPC is missing.
- Listener sheet: average rating + "রিপোর্ট বা ব্লক করুন" -> route `report-user`. New menu item "রেটিং ও ব্লক তালিকা" -> route `safety-center` (pending ratings + block list). Pending ratings card on Guest home.
- JS only (OTA-compatible). No SQL change; staging already has the safety RPCs.

## Native: phone-test fixes (clock picker, keyboard, mic permission) — 2026-12-15
- Listener slot form: no typing; new ClockField (booking/ClockPicker.tsx) = clock face, hour then minute (5-min steps), AM/PM. Stores HH:MM 24h as before.
- Screen: on Android adds bottom padding for the keyboard (edge-to-edge no longer resizes), so chat box/send stay visible. iOS keeps KeyboardAvoidingView.
- Mic/camera: asked when Listener turns ready, shown in ring-readiness card; if "don't ask again", opens app settings. Already-granted = no dialog.
- V3 flags reload when app returns to foreground; a network error keeps last flags (was: booking fell back to demo).
- Guest "নমুনা শ্রোতা" slots on GK's phone = demo adapter in an old Guest build (server has only the real slot). Reinstall Guest preview-1.
- JS only (OTA). Tested: typecheck, npm test, guest+listener android export, clock picker checked in web preview.
## Listener payout server (sandbox) — 2026-12-15
- New `supabase/sandbox/migrations/20261217000000_listener_payout.sql`: payout accounts (bKash/Nagad/bank) + requests, KYC = admin switch (default OFF, GK 2026-12-15), suspended blocked, booking due kept back, limits + 24 h new-account hold (admin settings), admin approve/paid/reject with payouts.manage + reason + audit. Money only via live `cash_post` (`withdrawal` reserve, `refund` on reject/cancel). Live withdrawal unchanged. Finance report functions re-created to read `admin_core.withdrawal_requests` (live + app). Details: `docs/payout/backend.md`.
- `StagingPayoutAdapter` now uses the server for accounts, balances and requests. Admin web: new `/app-payouts` page.
- Tests: sandbox-e2e 273 pass (new journey 08-payout, 19 checks), typecheck, `npm test`.
- Pending: GK OK to apply on staging (staging-db workflow picks it up after merge), production later.

## Security review: payout, OTP, passkey, deep link + admin RBAC (sandbox) — 2026-12-15
- Report: `docs/security/2026-12-15-payout-auth-review.md`.
- `20261217000100_otp_global_limits.sql`: hourly OTP caps (all 300, international 20; admin settings). Edge Function: no code echo on the live project, `otp_busy` error. App: PIN asked again before adding a passkey.
- `20261217000200_admin_rbac_live_rpcs.sql`: checked wrapper RPCs (permission + reason + live RPC + audit) and EXECUTE revoked from `authenticated` on the live admin write RPCs + full-number cash queues (sandbox/staging only). Admin web rates / user page / payouts use the wrappers. `run.mjs` re-applies the lock after the unchanged live checks.
- Tests: sandbox-e2e 279 pass, no known issues left (journey 09 security, 5 checks; 02/06/08 use wrappers), typecheck, `npm test`.
- Pending (GK OK): same revoke on production after the live admin site uses the wrappers; restrictive read policies on live cash tables.

## Listener: microphone permission was stripped — 2026-12-15
- expo-image-picker `microphonePermission: false` removed RECORD_AUDIO from the Listener manifest, so Android never showed a mic permission. Removed that option. Native change: needs the next APK (not OTA).
## Listener: reconnect fast after internet returns — 2026-12-15
- Presence ping retries every 5 s after a network error (was: next 25 s tick); realtime re-join reloads status. JS only (OTA). Mic permission fix is in PR 49 (native).

## Paid live chat (sandbox / staging) — 2026-12-15
- New `supabase/sandbox/migrations/20261218000000_paid_chat.sql` (schema `chat`): knock/accept, ৳1 per Guest message, Listener 10 free/day then ৳1 (admin settings), idempotent charge via live `cash_post` (existing `charge`/`platform` kinds), 120 words, no digits/number words/email/link/apps (warning then 7-day suspension), chat-only block, report, Admin RPCs. Flag `chat.paid_messages` OFF.
- Rules in `packages/shared-core/src/chat.ts` (+ unit tests). App: menu "মেসেজ" (Chat/Request tabs), chat screen with price/free count, home card + Knock button on Listener sheet. Admin web `/app-chat`. Details: `docs/chat/README.md`.
- Tests: sandbox-e2e 296 pass (journey 10 chat, 16 checks), typecheck, `npm test`.
- Pending: GK OK to apply on staging + turn flag on there; separate audio/video call blocks; push for new messages.

## Separate audio / video call blocks (sandbox / staging) — 2026-12-15
- New `supabase/sandbox/migrations/20261218000100_call_block_media.sql`: `safety.user_blocks` gets `audio`/`video` flags (old blocks = both). Instant ring (`cash_start_call`, `cash_incoming`), online list and booking (slot list + book) check the media of that call only. New RPCs `safety_set_call_block`, `safety_my_call_blocks`, `chat_my_blocks`. Patches are exact-text (stop if not found once).
- App: block sheet and block list show three switches (audio, video, chat). Docs `docs/chat/README.md`.
- Tests: sandbox-e2e journey 11 (8 checks), typecheck, `npm test`.
- Pending: GK OK to apply on staging; production needs separate OK (replaces live call functions).
## 2026-12-16 — download-page

- পরিবর্তন: ডাউনলোড পেজে ব্র্যান্ডের রং, বিদ্যমান অ্যাপ লোগো ও মোবাইল উপযোগী গেস্ট এবং শ্রোতার বাটন যোগ করা হয়েছে।
- যাচাই: HTML ও স্ক্রিপ্টের স্থানীয় যাচাই পাস। পূর্ণ npm যাচাই CI-তে বাকি।
## 2026-12-16 — admin-broadcast-ui

- পরিবর্তন: অ্যাডমিন ড্রয়ারে ব্রডকাস্ট ও নমুনা বার্তা, ছবি, সময়সূচি এবং প্রিভিউ যোগ করা হয়েছে।
- যাচাই: কোড পর্যালোচনা করা হয়েছে। টাইপচেক ও ব্রাউজার যাচাই বাকি। সার্ভার বা নোটিফিকেশন সংযোগ নেই।
## 2026-12-16 — states

- পরিবর্তন: গেস্ট ও শ্রোতার তালিকা, ঘোষণা, ইতিহাস, চ্যাট এবং নির্বাচিত ওয়ালেট ও স্ট্যাটাস পর্দায় লোডিং, খালি ও পুনরায় চেষ্টার উপাদান যোগ করা হয়েছে।
- যাচাই: কোড পর্যালোচনা করা হয়েছে। পূর্ণ টাইপচেক ও ডিভাইস যাচাই বাকি। সব পর্দায় তালিকাভিত্তিক স্টেট প্রযোজ্য নয়।
## 2026-12-16 — live-checklist

- পরিবর্তন: লাইভে যাওয়ার পরীক্ষা, জিকের করণীয় ও রোলব্যাকের নির্দেশনা যোগ করা হয়েছে।
- যাচাই: ডকুমেন্ট পর্যালোচনা করা হয়েছে।
- বাকি: CI ও প্রযোজ্য হাতে পরীক্ষা। লাইভ, ডেটাবেস, নিরাপত্তা ও টাকার নিয়ম অপরিবর্তিত।
## Admin Broadcast push (backend, flag OFF)
- Added: sandbox migration admin_broadcast, Edge Function native-broadcast, app token registration + Android 13 permission, Guest app gets call-native/Firebase. See docs/broadcast/README.md.
- Tested: CI only. Pending: admin UI (ChatGPT), function secrets + deploy, new APK.


## ChatGPT batch 4 — বাংলা, অ্যাক্সেসিবিলিটি ও সহায়তা

- Batch 2-এর onboarding, notice/help, legal reading ও profile/settings UI একত্র করা হয়েছে।
- Guest, Listener ও Admin-এর প্রদর্শিত লেখার বানান ও বাংলা পরিভাষা সংশোধন, shared control labels, বড় লেখার wrapping এবং role অনুযায়ী FAQ যোগ।
- পরীক্ষা: পরিবর্তিত TypeScript/TSX-এর local syntax check। পূর্ণ typecheck, test ও device review বাকি।
- টাকা, নিরাপত্তা, ডেটাবেস ও production অপরিবর্তিত। CI merge-এর আগে চালাতে হবে।
## 2026-12-16 — onboarding

- পরিবর্তন: প্রথমবারের তিনটি পরিচিতি পর্দা, এড়িয়ে যাওয়া ও লগইনে যাওয়া যোগ করা হয়েছে।

## 2026-12-16 — notice-help

- পরিবর্তন: নোটিশের তালিকা ও বিস্তারিত, সাধারণ প্রশ্ন এবং নমুনা সহায়তা ফর্ম যোগ করা হয়েছে।

## 2026-12-16 — legal-screens

- পরিবর্তন: নীতিমালার পাঠযোগ্য বিন্যাস, সংস্করণ, তারিখ ও অপেক্ষার স্থান যোগ করা হয়েছে।

## 2026-12-16 — profile-settings

- পরিবর্তন: প্রোফাইলের বিন্যাস, ফোনের রং ও নোটিফিকেশন অনুমতির সেটিংস যোগ করা হয়েছে।
- যাচাই: সোর্স পর্যালোচনা। পূর্ণ টাইপচেক ও পরীক্ষা GitHub CI-তে যাচাই করতে হবে।
- বাকি: ডিভাইস পরীক্ষা। লাইভ ডেটাবেস, টাকার নিয়ম ও নিরাপত্তা অপরিবর্তিত।

## ChatGPT batch 3 — UI and guides

- Complete: Listener earnings chart and session history, Guest wallet/history polish, Admin dashboard and tables, shared screen/press feedback and haptics, Banglish Guest/Listener guides.
- Tests: TypeScript syntax check passed for changed files. Full typecheck and npm test deferred until before merge at owner's request.
- Pending: One CI run and device visual review before merge.
- Safeguards: No financial, security, database or production changes.

## Batch 4 — remaining UI polish

- Admin rates, bookings, reports and flags headers, listener profile sections and booking cards polished. Existing category editor reused.
- Local TypeScript syntax: 7 files, zero errors. Full CI and device review pending.
- No database, financial or security rules changed.

## Android signing Gradle append

- Separate the signing block from Expo's generated app/build.gradle even when it has no final newline.
- Verified script syntax and both append boundaries with synthetic signing inputs. Pending: signed Guest and Listener release builds.

## Android release Java toolchain

- Use CI's installed JDK 17 without downloading the Foojay resolver. Verified the edit against React Native's installed Gradle settings. Signed build verification pending.

## Production APK 1.0.1 — 2026-12-16

- Guest and Listener app.json version: 1.0.1; base Android versionCode: 1 → 2. Signed release workflow retains its tag-derived versionCode (1.0.1 = 1000199, above 1.0.0 = 1000099).
- Verified PR #93 native channel opurnota_chat_v1 (বার্তা, HIGH, default Android notification sound, vibration) in @opurnota/call-native, an autolinked Expo module dependency of both apps. No expo-notifications dependency is required for this native implementation.
- Validation: source review; no additional local tests per owner. Existing CI/release workflows run typecheck and tests. Signed builds and device heads-up delivery pending.
- Release tags: guest-v1.0.1 and listener-v1.0.1. Future production OTA must use those tags (runtimeVersion 1.0.1); leave preview_version empty because that override is beta-only. For preview APKs of version 1.0.1 only, use preview_version=1.0.1 with a beta tag.
- Package ids, signing, OTA_UPDATES_URL, database and money/chat rules unchanged.


## Background presence and notification APK 1.0.2 — 2026-12-16
- Final owner rule supersedes the earlier 12-minute proposal: silent persistent foreground service (অপূর্ণতা চালু আছে), 60-second ping, reboot/package-update restart, stop on logout. Android specialUse service avoids dataSync's six-hour timeout. Bounded renewed partial wake lock; battery exemption requested. Doze/OEM restrictions/Force stop remain platform limitations; continuous service costs battery.
- Backup native FCM presence_ping -> restart service when permitted + silent network-constrained WorkManager ack (expedited on Android 12+ high-priority delivery; ordinary work on older Android avoids an unwanted foreground notification). Five-minute Vault-authenticated cron batches; online requires an authenticated ack within TWO minutes. Invalid FCM device removal clears only its session ack; other active devices remain reachable. Listener manual switch untouched.
- Shared AES-GCM Android Keystore auth storage for JS and native worker/service, migrating old SecureStore on read and persisting refresh rotation to the same session. Background acks require their registered device and a live auth session. Both roles unregister the device token on logout.
- Existing incoming-call service/full-screen CallStyle/ringtone retained; catch restricted FGS starts with a call-notification fallback; expired actions rejected. Native decline now uses the EXISTING cash_answer_call(p_accept=false) RPC without opening JS. No money/call acceptance rules changed.
- Missing notification/sound/heads-up, microphone/camera, full-screen and battery permissions are requested each login/restored login. Bengali, dismissible settings screen for denied/special permissions. No changes to logo, existing screens or business policies.
- Cold/warm notification taps consumed after auth/app lock: existing chat_my_conversations authorizes the target thread; call taps open native incoming call UI, missed calls open history. Foreground chat notifications use the existing HIGH channel.
- Migration: supabase/migrations/20261216040340_presence_background.sql, identical owner copy live-sql/29_presence_background.sql. Only verified Guest liveness CTE patched in chat_contacts. No money/chat/booking policy change.
- Guest + Listener 1.0.2, base versionCode 2 -> 3. Release workflow preserves tag-derived code 1000299, existing two-ABI universal APK and signing. OTA runtime 1.0.2; production publish guard rejects a tag different from current app.json. Use guest-v1.0.2/listener-v1.0.2, no preview_version override.
- Validation: npm ci, full monorepo typecheck and all 37 existing tests passed locally (same checks as the workflow; no new tests). Live migration applied and native-push v5 deployed; verified active five-minute cron, two-minute ack window, private RLS and authenticated RPC. SQL copy saved in Library /Opurnota apps/live-sql/29_presence_background.sql. Added per-session transaction locking against logout/ack races and avoided native refresh racing foreground JS.
- Owner explicitly requires asking before ANY APK build. PR kept DRAFT so automatic Android APK jobs do not run. No release tag/build or production OTA started. Pending approval, signed universal APK builds, production OTA and Library /release/production copies. Physical-device locked/Doze/reboot delivery remains unverified.

## APK 1.0.2 native audit additions — 2026-12-16
- Existing: speaker/earpiece control, expo-keep-awake during calls, expo-local-authentication + biometric SecureStore quick login, react-native-passkey 3.7.1 in BOTH apps. No auth flag/Auth setting changed.
- Added: Agora route-driven earpiece-only proximity (off for Bluetooth/wired/speaker/video), optional Bluetooth permission at login/call, microphone/camera foreground service for ongoing calls. Screen-awake remains the existing Expo implementation. Native compile and real-device routes/background media await the approved APK workflow.
- Added: per-owner FLAG_SECURE before rendering call/chat content and React Native Modal windows; native incoming-call Activity also secure. Capture protection covers normal Android screenshot/recording APIs, not another camera/rooted devices.
- Added: white vector notification icon + Firebase default icon metadata; all native notifications use it. Original 6,280-byte bundled looping ringtone, reproducible generator, respects silent/vibrate mode. Launcher logo unchanged; universal arm64/armeabi build unchanged (exact APK size naturally changes with new native resources).
- Added: gallery/camera shared picker in profile/KYC. Profile uploads use a NEW public avatars bucket (5 MB jpeg/png/webp), authenticated owner-folder policies; live migration 20261216042541_native_avatar_upload.sql applied and verified. Never put KYC documents there. Existing KYC submit adapter still sends metadata/last four NID digits only; document-upload backend was not part of this native picker task.
- Added: in-app APK download/installer handoff, SHA-256 + expected size/version + same package/signing certificate checks, private-cache FileProvider and on-demand install-source settings. Android still requires the user to approve installation.
- Added: verified HTTPS intent filters and auth-gated link routing. Domain association is deployed and documented separately in web PR #96; role-specific /guest and /listener paths, /home/a and /home/b; shared links use Android's chosen default. Certificate verified from both successful 1.0.1 release logs. No Supabase native passkey flag or RP/origin settings enabled.
- Security advisor notices for presence_acks no policies and the authenticated SECURITY DEFINER ack RPC are intentional: direct access is revoked; only the RPC writes after active-session, actor/role/block and optional device-token checks. No new avatar-policy advisory was reported.
- APK build remains NOT authorized until owner answers the pre-build question. PR stays draft; no release tag/APK/OTA started. Source checks and final review follow, physical-device behavior remains unverified.


## Android domain association and production approval — 2026-12-16
- Isolated opurnota-android-links Worker and exact-path route serve /.well-known/assetlinks.json. Live JSON matches both production package IDs and the SHA-256 verified from successful Guest/Listener 1.0.1 release logs; existing site configuration untouched. Source in PR #96.
- Owner explicitly approved direct production 1.0.2 release after the native audit. PR #95 is merged. Earlier pending-approval notes are historical; signed builds/OTA/Library delivery may now proceed. No further approval is needed for this release.

## APK update discovery fallback — 2026-12-16
- Production has no DOWNLOAD_BASE_URL and publishes APK/latest.json to GitHub Releases. Added JS-only fallback to discover the highest version for the correct app/channel instead of silently disabling in-app update checks (or using the other app's single GitHub latest release).
- Native verified APK installer is already in the approved 1.0.2 builds. This compatible change will be published in the requested runtime-1.0.2 production OTA after signed builds pass. No native/signing/business-rule change; no rebuild needed for this JS fallback.
- Existing typecheck/tests required before merge. Public GitHub API rate limiting/offline failures fail quietly; existing configured download-base installations retain their current path.

## Urgent audio-call authentication repair — 2026-12-16
- Owner reports accepted audio calls disconnecting. Live logs at 15:28 Dhaka show call_agora_context 200 for one party, 401 with an expired JWT for the other, followed by cash_end_call. The native background worker refreshes shared storage without a React auth event, while CallProvider was sending its cached React session access token.
- Fix: fetch the current session from Supabase storage for EVERY initial/renewal media-token request, and retry authentication failure once with refreshSession. Server membership checks and all call/money rules unchanged. JS-only, must publish production OTA to BOTH runtime-1.0.2 apps immediately after checks/merge.
- Additional diagnosed gap: native BookingSessionScreen remains a heartbeat/demo screen, with no Agora engine or scheduled native ring integration. Two native bookings today show zero connected_ms and no Listener join; do not claim scheduled calling works until real media and two-party ringing/accept are implemented and verified.
- Install-failure count is not recorded by current telemetry. Owner reports Android 'App not installed'; no model/Android version yet. Repo is private again, so unauthenticated GitHub download/discovery is unsuitable for public distribution. Installation compatibility/download/signing verification remains pending; no install-count claim.

- Native ongoing calls: send the end RPC independently of peer signaling, close on an explicit Agora peer quit, and surface join failures. The silent audio report still needs a two-device reproduction and audio diagnostics.

- Check Expo OTA before GitHub APK metadata so slow APK lookup cannot delay JS fixes. Native UI typecheck passed. Device update delivery still needs verification.

- Added direct call beside the online listener message button, with current rate confirmation and target-only eligibility checks in the new RPC. Native UI typecheck passed. Sandbox migration and device call verification pending.

- Direct call offers both supported media options when a listener accepts both. Native UI typecheck passed. Device verification pending.

- Booked audio/video uses the existing Agora provider with participant and time checks. Attendance is separate from media heartbeats. Native UI typecheck passed; device and settlement verification pending.

- Show the next booking on Guest and Listener home, with a shortcut once the booking starts. Native UI typecheck passed.

- Added an update button at the top of both home screens. It checks published APK metadata and uses the existing signed APK installer path, or downloads and applies an OTA. Native UI typecheck passed; rollout pending.

- Compact the update card below both home headers and reduce the padding of the card beneath it. Native UI typecheck passed; device visual check pending.

## Admin individual support chat
- Added support inbox and per-user chat to admin profiles for Guest and Listener. Uses existing support messages and send RPC. Pending deposits appear alongside the conversation and use the existing checked payment review flow, with transaction reference, verification and reason.
- Validation passed: npm ci, npm run typecheck and npm test (37 tests). No database migration or financial rule changes. Production deployment and device verification remain pending.

## Admin Cloudflare deploy dependency fix
- Pin OpenNext Cloudflare 1.20.0 and Wrangler 4.86.0 for Next 16.5.1. Deployment 4 failed during npm peer resolution with adapter 1.21.1. The pinned install succeeded locally. Production redeploy pending.

## Admin Worker runtime recovery
- Restored previous Worker after HTTP 1101; verified live root returned 200. Pin OpenNext 1.20.20 and Wrangler 4.148.0 for Next 16.5.1. Upload a version preview and require a successful HTML response before promotion. Local OpenNext build passed. Exact production exception unavailable in observability logs.

## Admin profile WhatsApp
- Added a WhatsApp link beside the existing phone number on user profiles. Normalizes Bangladesh numbers and hides the link for invalid or missing numbers. No data or permission changes.

## Admin live monitoring
- Added Live Monitoring dashboard and detail pages with 10-second refresh and elapsed timers. Read-only permission-checked RPC; npm ci, typecheck and 37 tests passed.

## Live Users role filter
- Added All, Guest and Listener filters to Live Users. Filtering uses the existing refreshed snapshot and preserves selection across updates.

- Restore Guest and Listener WhatsApp profile links removed in #111. Production deployment pending.

- Admin profile WhatsApp menu offers Personal and Business with Android package targeting. Phone verification pending.

- Admin support inbox now lists message previews, unread counts, and reply status with search and filters. Added permission-checked inbox and resolve RPCs. Admin typecheck passed. Migration and deployment pending.

- Open support inbox conversations on a standalone chat page with the name, payment requests, reply, resolution, and back to inbox. Admin typecheck and repository tests passed. Deployment pending.

- Admin session history adds filters and read-only call and booking details. Admin typecheck passed. Production migration and deployment tracked separately.

- Added admin Guest free mode with Dhaka expiry, audio/video selection, per-offer history, and call settlement that pays listener earnings from the platform. Admin typecheck and 37 tests passed; billing verification and rollout pending.

- Add Dhaka start and end times to Guest free mode. Both call entry points enforce the scheduled window. Admin typecheck and local SQL billing checks passed.

- Free Mode shows current status below the form and moves stopped/expired offers to a separate history route. Admin typecheck passed.

- Guest-only free offer popup on sign-in and cold open, with matching free call labels and a server guard against paid fallback at expiry. Native UI typecheck and 37 tests passed.


## Referral tree account module — 2026-12-19
- Added mixed Guest/Listener invitations, two-level tree, reward history and a clearly hypothetical monthly calculator to the signed-in menu. Separate additive sandbox schema defaults OFF with zero budget, 5%/1% caps and 12-month immutable referral windows. Admin approval uses the existing cash_post route and never edits billing functions.
- Validation: npm ci, full monorepo typecheck and all 37 existing tests passed. New isolated PGlite suite passed 32 checks for maths, access, cycles, KYC, refunds, budget retry, two-party pool splitting and duplicate credits.
- Implementation decisions: retain a 30-day code claim window; start 12 months at claim; seven-day review delay; split the same net pool across the two participants if both are referred; manually accrue batches of 200. Only charged cash dispatches are eligible, booking-only settlements are excluded. No automatic recovery of rewards refunded after release.
- Pending: paired admin control PR, real sandbox migration rehearsal, device review and rollout. No production SQL, OTA or APK build performed. Indirect commission needs the owner's stated legal clearance/licence before activation. See docs/referrals/tree-model.md.


## Referral tree admin controls — 2026-12-19
- Separate admin branch adds the referral menu/page, current status, bounded rates, budget, legal reference, mandatory reason, manual accrual and paginated commission approval/rejection. Depends on the referral-tree native/backend PR.
- Validation: combined local monorepo typecheck and all 37 tests passed; backend's 32 synthetic checks passed. No admin browser/device or real sandbox rehearsal performed. No production SQL, deploy, OTA or APK build performed.

- Owner menu correction: replace Rewards & Referrals in its existing position with রেফারেল ও আয়, keeping the gift icon and rewards.read permission. Removed the duplicate new menu entry. Verified exactly one referral navigation entry. Existing rewards page/data retained; production deployment remains pending.


## Lifetime referral rollout revision — 2026-12-19
- Owner supersedes the initial 12-month and split-net model: lifetime direct 5% and indirect 1%, each participant path on the full platform net (maximum 12% per session). Owner explicitly removes the mandatory legal-reference software gate and authorises enabling the system. No claim of legal approval.
- Full descendant tree, role-specific share links, stored link-code registration prefill and manual code fallback after a fresh install. Additive backend also covers settled bookings and automatic five-minute held accrual. Optional budget is uncapped by default; existing direct expense 0 retained. Wallet release remains audited admin approval with KYC, duplicate and refund checks.
- Validation: monorepo typecheck, all 37 existing tests and 42 isolated PGlite referral checks passed. Device signup/media tests remain unperformed. Deployment results will be recorded after rollout.


## Lifetime referral production rollout completed — 2026-12-19
- Merged #123 and #124. Live Supabase vjtiidrjhlscirhwcufa migration lifetime_referral_tree applied. Both switches enabled: direct 500 bps, indirect 100 bps, lifetime, full platform net per participant path. Existing direct expense is 0; optional budget is NULL (uncapped). Five-minute cron verified active with successful run.
- Production admin workflow 50514354482 attempt 2 succeeded, promoting Worker version 08b629b7-ca50-40d9-af3e-db1ec5ffd73f to 100%. Listener OTA 50514454398 attempt 2 and Guest OTA 50514536069 attempt 2 succeeded for runtime 1.0.2 at commit 8216a136b534a903b544b53adf6080f94d9d9fec. Both OTA endpoint checks returned HTTP 200. First attempts were blocked by GitHub billing while visibility was being resolved; owner made repository public and retries succeeded.
- Validated locally: npm ci, full typecheck, 37 existing tests, 42 isolated referral checks. Production grants deny anon dashboard, direct user ledger access and private accrual execution. Security advisor's private-RLS/no-policy INFO and authenticated SECURITY DEFINER RPC warnings are expected; actor/role/admin guards enforce access.
- Remaining limitations: no physical-device end-to-end signup/call verification. Live admin page reaches its normal sign-in wall; signed-in UI was not inspected. A new install requires manual referral code entry, while an installed updated app prefills the code from a compatible link. Code claims retain the 30-day registration window. Wallet release remains admin-approved/KYC-gated; later refunds need finance review. No native APK build was started.


## Free offer running and stopped records — 2026-12-19
- History now includes every saved offer, defaults to the active offer and shows set/start/end/stop timestamps. Existing controls and history route retained. Running sessions and finalized records are shown separately, with completed-only time/payment totals and unique Guest counting across both.
- Reporting RPC only extended with running rows/count. Existing billing, scheduling, wallets, booking and native apps untouched. Current created_at ordering preserved. Stale async responses cannot overwrite a newer selection.
- Validation: npm ci, full monorepo typecheck, 37 existing tests passed; isolated PGlite checks passed for offer separation, live/completed rows, duplicate earning aggregation, unique Guest, call-end transition and permission denial. Physical-device/signed-in admin UI not yet tested. Production reporting migration and Admin deployment follow merge.


## Referral invitation links — 2026-12-20
- Codex updated both existing invitation buttons to display the role-specific URL with its referral code. The adjacent icon selects the URL for Android's Copy action. JavaScript only, compatible with OTA. Device validation and rollout pending.

## Previously omitted live withdrawal date change — recorded 2026-12-20
- Codex applied owner-approved Supabase migration withdrawal_next_payment_day_exclusive to vjtiidrjhlscirhwcufa. Requests made on a payout day now use the following payout day, calculated in Asia/Dhaka. Pending Nusrat withdrawal dated December 20 was corrected to December 30. Live readback confirmed December 30. The earlier combined test response exposed only the final SELECT, so full boundary-test results were not captured.

- Follow-up (Codex, 2026-12-20): the owner scoped the copy UI to Listener. Guest keeps its previous share action. Both initial OTA runs failed before a confirmed rollout.

- Codex fixed the Listener referral input ref type using React’s component ref type after the production OTA typecheck failed. CI and Listener OTA verification pending.

- Codex restored the original Android share menu for Listener invitations at the owner’s request. Listener OTA pending.

## Admin support browser push — 2026-12-20
- Added explicit per-phone push opt-in in the admin support inbox, admin-only session-bound subscription RPC, and incoming user message or new deposit support message trigger. Reuses the existing VAPID dispatcher and opens the admin support inbox; admin replies and other automatic system messages do not notify. No separate deposit trigger or finance changes. npm ci, typecheck and 37 tests passed; live rollout pending.


## Admin support mobile layout — 2026-12-20
- Reworked support inbox into compact conversation rows with short Dhaka timestamps, a clear search field and notification setting. Conversation uses distinct incoming/admin/system bubbles, a collapsible pending-deposit section, larger touch targets and a bottom reply composer; existing message, review, read, and push behavior retained.
- Validation: npm ci, full typecheck and 37 tests passed. Signed-in mobile browser check and production admin deployment pending.

## Admin support chat scroll — 2026-12-20
- Removed the expanded conversation's nested height limit and sticky reply form so mobile page scrolling reaches every message and the full composer. Compact embedded chat retains its bounded scroll. npm ci, typecheck, 37 tests passed; deployment pending.

## Guest free-to-paid call continuation — 2026-12-20
- Owner-approved billing fix: after the Guest free-offer daily cap, a funded wallet continues at the regular per-minute rate. A stale app request can also start a paid call; the active-offer response stops showing free after the cap. Settled offer usage counts only free seconds, and calls connected before migration keep their earlier free billing.
- Validation: npm ci, monorepo typecheck and 37 tests passed. Live rollout pending. No native app change.

## Listener payout destination lock — 2026-12-21
- A Listener can save an initial bKash, Nagad or bank destination once. Subsequent self-service additions and removals are rejected by the payout RPCs; authenticated table writes remain revoked. Existing destinations and payout requests are preserved. Listener UI directs changes to support.
- Validation: npm ci, monorepo typecheck and 37 tests passed. Production migration and Listener OTA pending.

## 2026-12-22 Full Friendly Session + 1.0.4 (Claude)
- Guest home card "Full Friendly Session" (video, fixed price/length, admin-selected Listeners only, count online, 0 = no call); Listener ring screen shows session + pay; 2-minute warning; admin page /full-friendly-session (sessions, Full/Per minute, select Listeners). Location now asked on the login permission page. Version 1.0.4.
- SQL: live-sql/33_full_friendly_session.sql (NOT applied; patches live cash_close/cash_confirm_call by anchored replace). Tested: tests/sandbox-e2e journey 12 (315 checks pass). Pending: apply 30-33 on live, admin deploy, APK build.

## 2026-12-22 Listener Full Friendly Session card refresh (Claude)
- Listener home re-reads fs_am_selected on open, pull-to-refresh, return to foreground and every 45 s; a failed read keeps the last value. JS only (OTA). Tested: typecheck.

## 2026-12-23 Opurnota Admin app (Messenger style)
- New apps/admin-app (app.opurnota.admin): admin email/password + 2FA login, chat inbox/chat with photos, admin->user voice call (admin_call_request), deposit/withdraw approve/reject with name+amount confirm, push (new user message, new cash request).
- Server: live-sql/37_admin_messenger.sql (+ rollback) needs live-sql/36 (PR 176) first. native-push edge function gained types admin_support/admin_cash. Release tags admin-vX.Y.Z; secret ADMIN_GOOGLE_SERVICES_JSON_BASE64.
- Pending: user-app photo button (OTA), SQL 37 + function deploy on live, Firebase app for app.opurnota.admin, first APK.
- Tested: typecheck only. Not phone-tested.

## 2026-12-24 Full Friendly Session: select all / unselect all (Claude)
- Admin page buttons "সবাইকে যোগ করুন / বাদ দিন" (one audit entry, later Listeners not auto-added). SQL live-sql/34_fs_select_all.sql (new function only, NOT applied). Tested: sandbox-e2e journey 12 (122 checks), admin tsc.

## 2026-12-24 Full Friendly Session: Listener ON/OFF + agreement, big-offer card, admin history (Claude)
- Selected Listeners get an ON/OFF switch (default OFF) with the 4-line agreement; only selected + ON + online ring and count. Guest card shows the biggest offer (name, minutes, price). Incoming screen shows offer name, minutes, pay. Admin page: ON/OFF per Listener, history of session calls and ON/OFF log.
- SQL live-sql/35_fs_listener_toggle.sql (NOT applied; after it, every already selected Listener is OFF until they turn it on). Tested: sandbox-e2e journey 12 (124 checks), typecheck, admin tsc. In-call video chat is a separate thread, untouched.
## 2026-12-24 Full Friendly Session: select-all reason fix (Claude)
- "সবাইকে বাদ দিন" did nothing when the reason was under 3 characters (silent return). Now an inline "কারণ" field and a visible error. Admin web only. Tested: admin tsc.

## 2026-12-24 Listener sees the biggest Full Friendly Session offer (Claude)
- Listener home card (switch on or off) shows the biggest offer: name, minutes, what the Listener gets (+ "আরও N অফার"). SQL live-sql/36_fs_listener_offers.sql (read-only function, applied on live). Tested: sandbox-e2e journey 12 (125 checks), typecheck.

## 2026-12-24 Guest: smallest offer first (Claude)
- Guest Full Friendly card shows the smallest-price offer; the list is sorted by price, small to large. Listener side unchanged. JS only, OTA.
## 2026-12-24 Listener: see all Full Friendly offers (Claude)
- ListenerHomeScreen: when Full Friendly is ON, a "সব অফার দেখুন" list shows every offer (name, minutes, listener pay). JS only, OTA.

## 2026-12-25 Guest: balance line in Full Friendly confirm dialog (Claude)
- Start dialog now says "ব্যালেন্সে পুরো টাকা না থাকলে কল যাবে না।" before "শুরু করবেন?". JS only, OTA.

## 2026-12-25 Admin-editable Full Friendly terms (Claude)
- SQL live-sql/41: support_private.fs_terms (1 row), fs_terms() read for apps, admin_fs_save_terms (rates.manage, reason, audit). Empty = app default text.
- Listener agreement dialog and Guest start dialog fetch fs_terms on open (fallback to built-in text on error). Admin page Full Friendly Session has a "শর্তাবলী / নিয়ম" card. Apps by OTA, admin by web deploy.

## 2026-12-25 Fix: admin Full Friendly text boxes reset while typing (Claude)
- The page's 15 s auto-refresh overwrote the terms boxes with the saved value. Boxes now fill only on first load.

## Admin User Chat History
- Added users.manage-only search, conversation cards and paginated read-only chat and call-chat history. Checked schema and permission wiring. Local clone blocked by TLS. CI, applying live-sql/admin_user_chat_history.sql and admin deployment pending.
- Added keyword search across saved app and in-call messages with one result per conversation, matching previews, and links to the matching message page.

## Call recording test setup
- Admin controls, private R2 downloads and timed cleanup scaffolding. Device-side audio/video capture and end-to-end test calls pending. No production rollout.
- Admin can save a selected-user list. Capture eligibility and native failure isolation require the recorder and device tests.
- Added selected instant-call remote stream capture on both Android devices and private R2 upload. Audio/video, failure isolation, downloads and expiry need two-phone testing before deployment.

## Call recording media filter
- Admin can choose audio calls, video calls or both. SQL 45 filters recording at capture and defaults to both for existing settings. Admin web deploy required.

## Call recording notice + upload fix — 2026-12-25
- `live-sql/46_call_recording_notice.sql` (+rollback, NOT applied): admin notice text; recording only when switch On + notice non-empty + BOTH people confirmed (call_rec_notice / call_rec_ack / call_rec_capture); call_rec_fail keeps failure reason on the row. 44/45 updates got the missing `where id` (live blocks UPDATE without WHERE).
- Apps: notice shown on the call screen, confirm after 2 s, capture retried until both confirmed. Upload fix: engine is released only after the recorder finished writing (was released at once = empty file); upload errors go to the recording row.
- Admin: notice box on Call Recordings. Worker: `/fail` route.
- Tested: typecheck only. Pending: apply SQL 46, deploy worker + admin, OTA, then 2-phone test.

## Call recording: scope pages + mid-call start — 2026-12-25
- `live-sql/47_call_recording_scope.sql` (+rollback, NOT applied): all Guests / all Listeners / chosen profiles, profile finder with photo, eligibility used by notice/ack/capture. Needs 44-46.
- Admin: /call-recordings (settings + 2 cards), /call-recordings/profiles (select all / guests / listeners / multi-select with photo cards), /call-recordings/list (record cards + download).
- Apps: loop for the whole call (every 3-8 s): fixed red "● এই কল রেকর্ড হচ্ছে" + admin text, then confirm, then capture. Admin adding someone mid-call starts recording; switching Off hides the label and drops the phone file.
- Tested: typecheck only.
## 2026-12-25 Admin Full Friendly: 3 top cards + sub-pages (Claude)
- /full-friendly-session now shows 3 cards (live now, enabled, history) that open /live, /enabled, /history. History card moved out of the main page. No SQL: uses admin_fs_overview / admin_fs_history. Sub-pages load once + refresh button (no polling). Admin web only.

## 2026-12-25 Admin Full Friendly: Live Connect Session page (Claude)
- 4th card "লাইভ কানেক্ট সেশন" -> /full-friendly-session/connected: sessions with state 'connected' now (guest, listener, session, elapsed/left, rates) + a History card of past connected sessions. Uses admin_fs_history, no SQL, no polling.

## 2026-12-25 Full Friendly: permitted Guests call one chosen Listener (Claude)
- SQL live-sql/42 (additive): fs_direct_guests, fs_can_direct, fs_direct_listeners, fs_start_direct (rings only the chosen online selected+ON Listener; same charge rules), admin_fs_direct_list/search_guests/set_direct/direct_status (rates.manage + reason + audit). Server enforces permission.
- Guest app: if permitted, the Full Friendly card opens a Listener list, then the package list, then the call. Not permitted = unchanged random. Admin: Full Friendly page card "সরাসরি কল পারমিশন" (/full-friendly-session/direct). Only Full Friendly is touched. Sandbox journey 12 extended (127 checks pass).

## Everyone story room
Guest and Listener home chat, separate daily quota, platform charges, seven-day expiry, free group reactions. Reviewed existing rates and wallet RPC. Pending CI, sandbox billing and phone tests. Apply everyone_story.sql before admin configuration.

Group chat production SQL applied. Removed room presence counter. Keep StoryRoom on main with video chat auto-open. Verify combined OTA on devices.

## 2026-12-27 One-level lifetime refer system (Claude, GK's rules)
- `live-sql/54_refer_system.sql` (+rollback, NOT applied yet; GK pastes it): schema `refer` (codes, links, bonus, withdrawals, audit, errors). One 6-digit code per user; links `opurnota.app/r/<code>` (Guest registration) and `/r/<code>/listener` (Listener registration). Guest code never works for a Listener account. Link is permanent for users; only admin can fix it (reason + audit). Only new accounts (<= 7 days, no paid call yet) can be linked.
- Bonus: trigger on `cash_ledger` (platform row of every closed call, normal + Full Friendly) pays 10% (admin rate) of that call's PLATFORM income to the referrer of the Guest and to the referrer of the Listener, straight into the wallet (kind `bonus`; platform side gets a negative row). No billing function changed; trigger errors are logged in `refer.errors` and never reach the call. Users never get platform income from any RPC.
- Guest can withdraw ONLY refer earnings (`refer_withdraw`, same cash_requests + admin flow). Deposits stay non-withdrawable.
- App: `ReferScreen` (replaces old two-level `ReferralScreen`), registration claims via `refer_claim`, `ReferAutoClaim` retries after a network failure. Old v3 referral claim UI removed from Rewards/Profile. Old referral_tree/growth tables and RPCs are left in the database untouched.
- Web: `/r/...` opens registration with the invite banner and code prefilled; after sign-up an "account created" page offers the right APK (`/get/guest`, `/get/listener` in the web worker redirect to the newest production APK from the OTA manifest) and "open app" (intent link).
- Admin web `/referral-tree` is now "রেফার সিস্টেম": rate/on-off, who brought whom (edit/remove with reason), bonus list with platform income (admin only), reverse a bonus.
- Tested: typecheck; SQL on a local Postgres with stub tables (claim rules, role rule, bonus math, idempotence, guest withdraw, admin edit/reverse); web build run in Chromium with a mocked server: Guest and Listener signed-in homes open, refer page, link -> registration -> account created page; worker redirect returns the real 1.0.4 APK. Not tested: admin page in a browser, real phone, SQL on live.
- Pending: GK pastes SQL 54, merge, OTA (both apps), web deploy (worker has the /get routes), admin deploy.

## 2026-12-27 Refer: link code locked, phone box fits, no Guest withdraw (Claude)
- Registration: a refer code that came from an invite link is locked (cannot be edited); a wrong code in a link is dropped with a short note and never blocks sign-up. Typing by hand stays for people without a link. Applies to Guest and Listener links.
- Phone number box no longer runs off the screen (minWidth 0); checked at 360 px.
- GK: refer bonus goes straight into the main wallet, no withdrawal request. Guest withdraw card removed; `live-sql/55_refer_no_guest_withdraw.sql` drops `refer_withdraw` (not applied yet).
- Tested: typecheck; web build in Chromium (mocked server) at 360 px: locked code, wrong-code link, sign-up, signed-in Guest/Listener homes and refer page. Needs OTA (both apps) + web deploy.

## 2026-12-27 Video call chat is charged like the message page (Claude, GK's rules)
- `live-sql/56_video_call_chat_charge.sql` (+rollback): `call_chat_send` now takes `p_price_seen`; new `call_chat_info`, tables `call_chat.settings` (`charge_on`, default OFF) and `call_chat.charges`. Applies to normal video calls and Full Friendly Session ('call:<id>'); booking chat stays free.
- Guest ৳1 per message; Listener uses the same daily free count as the message page, then ৳1. Ledger `charge` + `platform` with the MESSAGE id as source (no refer bonus). A guest charge cuts `cash_dispatches.stop_at` to what the new balance can pay; low balance refuses the message (error `low_balance`), never ends the call.
- Order: SQL 56 pasted (charging off) -> OTA with price text in `CallChat.tsx` -> `update call_chat.settings set charge_on = true;`. Older apps get `app_update_needed` when ON.
- Tested: SQL on local Postgres with stub tables; chat box and signed-in Guest/Listener homes in Chromium with mocked server. Not tested: real phone, real call.

## Native call notice wording
Both apps accept enabled nonempty notices, matching the server. Checked empty, disabled and custom wording. Pending device confirmation after OTA.

## Fewer chat requests (28 Dec)
`ChatScreens.tsx`: chat_status/chat_contacts/chat_my_conversations checks run only while the app is in the foreground (and once on return), the Messages page asks status once per cycle (no second timer), same request asked twice shares one call, thread screen asks status only on open and after send. Home card and Listener online strip refresh every 30 s while home is open only. Tested in Chromium (mock server, Listener): home 30 s cadence, 0 calls while hidden, 1 refresh on return, Messages page 1 call each per 30 s. Not tested: real phone.

## Screen share on/off switch (28 Dec)
Admin Maintenance page card "Screen share" (flag `support.screen_share`, default ON, SQL live-sql/62 + rollback). OFF: admin screen share button hidden, server refuses new screen share requests (`screen_share_off`), apps poll every 15 s instead of 3 s. Admin audio call (admin_call_request) untouched. Tested: SQL on local Postgres (ON/OFF/call/permissions/rollback/re-apply); admin Maintenance + user page in Chromium at 390 px with mock server. Pending: SQL paste on live, then admin deploy and app OTA.

## Main Account (28 Dec)
Admin menu "Main Account" (+ SQL 69 adds the third tag Bonus; Admin balance page: tag each admin-added balance bKash or Test purpose; Test purpose spending replayed per Guest ledger and shown as an expense; the admin web credit form asks for the tag) with sub-menu: Overview, Profit & Loss (6-month chart), Money in & out (all wallet movements, Other line), custom date range, bill photo (private bucket account-bills), Monthly expenses, Daily expenses, Money owed, Reports & CSV (old Reports page kept). Reads the live ledger only (platform income lines by note, wallets, withdrawals from both tables, dues, ledger-vs-wallet check). New tables only in schema `mainacct`; SQL supabase/migrations/20261228200000_main_account.sql (live-sql/67), rollback in supabase/rollbacks/. Writes need finance.export (Owner/Finance). Tested: SQL on local Postgres with live-shaped data, pages in Chromium at 390 px with mock server. Pending: GK pastes SQL 67 on live, then admin deploy.

## Admin access by menu (28 Dec)
Admin "Admins" page (Owner only): list of admins, tap one, per menu Off / See only / See & edit in 5 groups with "Set all" per group. SQL `live-sql/73_menu_access.sql` (+ rollback): tables `admin_core.menu_catalog` / `menu_map`; `admin_core.require()` now looks at which RPC called it (PG_CONTEXT) and checks that menu; admins without `m.<menu>:view|edit` tokens (Owner, not-yet-set-up admins) are checked exactly as before; the existing admin got tokens matching today's rights. Get-or-set functions (group chat switches, recording retention, screen share) call `require_edit`. Three table policies (group_announcements insert, profiles update, topup_messages insert) also need edit on their menu. Not covered by menu rules: support-photo and account-bill uploads (storage policies), `admin_save_support_push`, and `admin_set_staff_*`/`admin_record_audit` (legacy check). Tested on local Postgres with stub tables (Off/view/edit, nested `_checked` wrappers, run twice, rollback) and the page in Chromium at 390px with a mocked server. Not tested: real live database, real phone.

Update (28 Dec, same PR): a tokened admin is refused by any RPC that has no menu row (only admin_record_audit and the Owner-only staff functions use the old check). Helper frames growth/booking_private `require_admin` are skipped when finding the caller; all v3_admin_* and native_admin_booking_* are mapped. send_support_message/photo, process_due_bookings, recover_booking_dues, set_booking_slot_enabled (they call admin_can directly) are patched to need edit on their menu. Derived old permissions no longer give users.read/finance.read to Safety, Call feedback, App chat, Guest free mode (RLS leak). reports/call_ratings read policies need the Safety/Feedback menu. Storage upload policies are changed only if the SQL editor role may (the SQL prints a notice if not). Tested: all 236 map rows x every menu x Off/See only/See & edit (15,750 checks, 0 mismatches) plus targeted cases on local Postgres.

## 2026-12-31 Check Point (admin)
New admin page /checkpoint + live-sql/114 (read list + admin-only actions, no auto rules). Free-off via trigger on daily_free_usage, no billing function changed. Tested: list query on live (read-only), page screenshot at 390px, tsc. Pending: GK runs SQL 114, approves deploy.
