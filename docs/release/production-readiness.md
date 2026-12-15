# Production readiness — review draft, 2026-12-16

Updated authorization and backup/configuration blockers: see [production-execution-status.md](production-execution-status.md).

The following sections preserve the initial audit. Current approved snapshot recovery package and configuration results are recorded in that status document.
GK approved a branch + draft PR, not production execution. Each later phase needs GK's OK.
Repository: `gkpagla/opurnota-native-ecosystem` only.

## Evidence and limits

- Reviewed main `0f82d1a254decfe2d37c879b4fde507c1db444cd`.
- Read-only live catalog and migration history: `vjtiidrjhlscirhwcufa`.
- Live already has `booking_slots_cash_v1`, `booking_jobs_v1`, `booking_end_before_media`, and `call_ratings` migrations. Do not replay these or import the reference baseline.
- No staging connection is needed. Source dependency order comes from `supabase/staging/apply.sh`; it does not prove which hashes staging currently runs.
- No backup, transaction dry-run, production settings, signing keys or Firebase credentials were verified. No user/wallet rows or secret values were read.
- Cloudflare has Worker `opurnota-ota` and bucket `opurnota-ota`. No `opurnota-downloads` bucket appeared in the account inventory; confirm the intended download location before creating anything.

## Booking conflict list — review before SQL preparation

| Live object | Native source | Finding | Proposed production treatment |
| --- | --- | --- | --- |
| `public.bookings`, `public.booking_slots` | `booking.bookings`, `booking.slots` | Separate schemas; native schemas were absent in live catalog | Keep native objects isolated; never rename, alter or copy live booking tables/data |
| `public.booking_extend(p_booking_id uuid, p_client_request_id uuid)` | `public.booking_extend(p_booking uuid)` | Same RPC name, different signature; not an exact replacement, but incompatible API contracts | Use a distinct native name, proposed `public.native_booking_extend`, and update native callers/grants only |
| `public.booking_slots` table | `public.booking_slots(p_listener uuid)` RPC | A relation and function can legally share a name; still confusing | Prefer `public.native_booking_slots` for the native RPC |
| Existing public booking RPCs (`create_booking`, `booking_end_session`, `settle_booking`, etc.) | Native `booking_*` / `admin_booking_*` RPC family | Different contracts and settlement paths | Reserve `native_booking_*` / `native_admin_booking_*` for new native RPCs; preserve every existing public signature |
| Live booking jobs and settings | Native `booking_sweep` and new feature flag | Disabling native booking must not disable live booking | Native flag OFF only; do not change `public.booking_settings` or existing cron jobs |

These are proposals, not applied renames. GK reviews this list before implementation.
Existing live booking and native booking also need a concurrency review: separate tables alone do not prevent overlapping reservations or competing wallet settlement. Keep native booking OFF until that review passes.

## Other blockers to a direct staging replay

| Source | Live impact | Required treatment |
| --- | --- | --- |
| `sandbox/v3/004_break_dispatch.sql` | Replaces `cash_start_call` and `cash_incoming` | Exclude live replacements; separate additive helpers from them and resolve dependent features |
| `20261215000100_safety_block_instant_ring.sql` | Patches those same live functions | Exclude; do not claim native block enforcement is ready without a separate integration design |
| `20261218000100_call_block_media.sql` | Patches live call functions and native booking functions | Exclude unchanged file; isolate native changes only after booking rename review |
| `20261217000200_admin_rbac_live_rpcs.sql` | Ends by revoking live admin RPC access | Split new wrappers from the lock routine and its invocation; retain existing live grants |
| `sandbox/push/001_native_push.sql` | Adds trigger on `public.cash_offers`, replaces `support_private.presence_reachable(uuid,timestamptz)` | Closed-app ringing is blocked under the unchanged-live-rule constraint. Propose a separate additive native dispatch path; do not silently replace reachability logic |
| `20261217000000_listener_payout.sql` | New payout RPCs can post to the wallet; no payout enabled switch in settings | Add a server-enforced native payout OFF gate before considering production, preserving live withdrawal paths |
| `supabase/staging/apply.sh` and staging baseline | Prototype removal, baseline import, synthetic settings and grants | Never run against live. Its `DRY_RUN=1` skips SQL execution and is NOT a rollback validation |
| Source V3 SQL files | Some contain their own `BEGIN` / `COMMIT` | Do not concatenate unchanged into an outer rollback transaction; prepare a reviewed transaction-safe production bundle first |

All 24 native source SQL files require dependency/catalog review; the source order is in [production-source-order.md](production-source-order.md). No file is approved for live execution by this document.

## Production configuration checklist (names only)

GitHub Environment `production`, required reviewer `gkpagla`. All production credentials belong in this environment, never repository secrets. The checklist is not evidence that values are set.

| Kind | Names / purpose |
| --- | --- |
| Variables | `EXPO_PUBLIC_SUPABASE_URL` (live project), `EXPO_PUBLIC_SUPABASE_ANON_KEY`, `EXPO_PUBLIC_APP_ENV=production`, `OTA_UPDATES_URL`, `CLOUDFLARE_ACCOUNT_ID` |
| Variables to confirm | `ANDROID_CERT_SHA256`, `DOWNLOAD_BASE_URL`; optional `EXPO_PUBLIC_API_BASE_URL`, `OTA_BUCKET` |
| Android secrets | `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` — reuse GK's existing release keys |
| OTA secrets | `OTA_CODE_SIGNING_PRIVATE_KEY`, `CLOUDFLARE_API_TOKEN` |
| Firebase build config | Current release workflow reads only `LISTENER_GOOGLE_SERVICES_JSON_BASE64` for BOTH apps. Confirm it covers all four package IDs; otherwise propose per-app config selection before builds |
| Optional download storage | Secrets `DOWNLOADS_S3_ACCESS_KEY_ID`, `DOWNLOADS_S3_SECRET_ACCESS_KEY`; variables `DOWNLOADS_S3_ENDPOINT`, `DOWNLOADS_S3_BUCKET`, `DOWNLOAD_BASE_URL` |

Deploy list after separate approval: BOTH `native-push` and `native-broadcast` on live Supabase. Review JWT handling: push uses its shared bearer secret; broadcast also accepts an authenticated admin session. No function deployed by this PR.

GK enters `FCM_SERVICE_ACCOUNT_JSON` for Firebase `opurnota-5a2bd` directly in Supabase Edge Function Secrets, plus `NATIVE_PUSH_SECRET`. Do not send a key in chat, PR, repository or logs. GitHub production stores build/release credentials; the existing runtime needs its separate Supabase secrets.

Vault stores `opurnota_native_push_url`, `opurnota_native_push_secret`, and (when approved) `opurnota_native_broadcast_url`. Current Edge Functions read the FCM account from function secrets, not Vault. Do not put the FCM JSON only in Vault and expect the functions to work.

Native booking, paid chat, payout and broadcast must be OFF at the server before grants/jobs are exposed. Keep existing LIVE web booking settings unchanged. UI hiding alone is insufficient. Production currently hides native booking/chat/payout with environment gates; future flag enablement will need a reviewed client integration too.

## Approval sequence

1. GK reviews conflicts and proposed native names. Prepare only additive production SQL and necessary native integration changes in a follow-up review; inspect dependencies, privileges and OFF gates.
2. Before migration: confirm a usable backup and recovery procedure. Save schema/function/grant fingerprints. Run the reviewed SQL in one transaction ending in `ROLLBACK` (no embedded commits, background jobs or external HTTP sends). A rollback dry-run can still lock tables and consume sequence values, so choose a controlled window.
3. After dry-run review and a separate GK OK: apply the exact reviewed bundle. Verify protected live definitions/grants/settings unchanged and all four native features OFF. No wallet/user data migration.
4. GK enters runtime credentials in the dashboard; approve deploying both push functions only after the native ring integration blocker is resolved. Keep broadcast timer uninstalled while OFF.
5. Verify production environment reviewer, package IDs, auth phone/PIN/OTP flow and email-confirm setting without changing live auth defaults. Confirm repository visibility/budget at build time; it was public at initial audit.
6. After separate build approval: `guest-v1.0.0` and `listener-v1.0.0`, signed APK signature/version check, install alongside `.beta`. Test production OTA on controlled devices before public distribution. Download page deploy requires its own OK.
7. Smoke test with GK: login, displayed wallet balance, instant voice/video calls, background/closed-app ring, native flags OFF, admin-web login. Do not perform an unapproved payment or wallet adjustment.

This draft does not assert production readiness, an applied migration, or a successful device test.
