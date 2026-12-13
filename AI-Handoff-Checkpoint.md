# Opurnota handoff

Current hosting verification and remaining owner-only requirements are tracked in docs/TRANSFER-VERIFICATION.md. The executable 104-check PostgreSQL suite is under tests/current-live-parity. Read its scope limitations before interpreting the results. A GitHub Actions workflow runs this isolated suite when its files change.

## Read first

Owner wants concise Banglish updates and complete relevant tests. Read targeted functions using search. Never dump lockfiles, whole migration histories or archived references into chat.

## Product decisions

Guest Android and Listener Android will be signed APKs distributed from opurnota.app and Facebook links. Admin is Next.js web plus installable PWA. iOS initially uses the web PWA. Guest role a, Listener role b. New UI/UX and additional features are welcome. Existing current live behavior, financial rules and data are authoritative. Treat local snapshots as evidence requiring verification, not automatic proof of deployed rules.

## Current development state

Native source from the separate AI development conversation is not yet imported. The app and package directories are planned structure only. Import the latest verified native source before claiming a buildable app or enabling APK releases.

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
