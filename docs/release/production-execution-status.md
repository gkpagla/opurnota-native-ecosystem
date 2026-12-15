# Production execution status — 2026-12-16

This status supersedes the earlier approval status in production-readiness.md.

## STOPPED — current authoritative status (2026-12-16, Asia/Dhaka)

GK instructed: save all work to PR #74 and stop. Do not run any new live migration, deploy, build or release. This instruction supersedes earlier authorization statements below. The pending migration-03 permission question is withdrawn; no permission is assumed.

Read-only live migration history confirms **2 of the 24 rollout migrations applied; 22 remain**:

| State | Migration | Recorded version |
| --- | --- | --- |
| Applied | `native_prod_20261216_01` — admin foundation | `20261215221937` |
| Applied | `native_prod_20261216_02` — reward permissions | `20261215221939` |
| Not applied | `native_prod_20261216_03` through `native_prod_20261216_24` | None |

Next unexecuted source: `supabase/sandbox/migrations/20261214020000_admin_operations.sql` (KYC/admin operations). Its `admin_core.kyc_requests` table is absent on live. Do not replay steps 01/02.

Recovery snapshot: schema **`backup_20261216`**, migration `production_recovery_snapshot_20261216`, version `20261215221133`; captured 2026-12-16 04:11:33 Asia/Dhaka. Read-only verification confirms all 49 recorded table copies still exist. This is a same-database snapshot, not an off-site/full database backup. Snapshot setup is separate from the 24 rollout steps and is not included in the 2/22 count.

Transaction check: `pg_stat_activity` returned no other sessions in `idle in transaction` or `idle in transaction (aborted)` states. No outstanding agent-owned transaction handle exists; no rollback was needed. Committed migrations 01/02 were not reversed. Neither Edge Function was deployed in this stop/save task.

Prepared SQL remains reproducible with `python scripts/production/prepare.py` (local file generation only, no database connection); exact per-step SHA-256 values are in `supabase/production/apply-manifest.json`. Recovery scripts, source order and preparation notes remain in this PR. Prior typecheck, 37/37 tests and recovery checks are recorded below; this checkpoint only changes documentation.

---

## Authorization and completed recovery preparation

GK approved the booking namespace proposals, all three live function replacements, and the recovery package of a same-database data snapshot + three function rollback + new-object cleanup script. A pg_dump/off-site backup is not being claimed or required again under that accepted scope.

- Live snapshot created at **2026-12-16 04:11:33 Asia/Dhaka**, schema `backup_20261216`, migration `production_recovery_snapshot_20261216`.
- **49 tables** copied from public/support_private plus auth.users/auth.identities, in one REPEATABLE READ transaction. Each copy matched its source row count and a sorted per-row digest. A second read-only verification matched every saved digest. Actual user data and credentials remain in the private database; none are in the PR.
- Snapshot schema usage denied to PUBLIC/anon/authenticated/service_role; all copied and metadata tables have RLS with no client policies. No source rows changed.
- Original three function definitions remain unchanged. Original function definitions, effective grants, relation/trigger/schema inventories are also stored privately for recovery checks.
- [create-data-snapshot.sql](../../supabase/production/create-data-snapshot.sql) creates the snapshot once and refuses to overwrite an existing schema.
- [20261216-live-call-functions.sql](../../supabase/production/rollback/20261216-live-call-functions.sql) contains the three pre-apply function bodies.
- [remove-native-objects.sql](../../supabase/production/rollback/remove-native-objects.sql) restores those bodies and affected effective grants, removes only allowlisted new RPCs/schemas/triggers, preserves original overloads, and aborts if an original relation/function/trigger would disappear or another original function has drifted. It retains the snapshot itself.
- Cleanup is MANUAL, not executed on live. It never blindly restores snapshot rows over subsequent legitimate wallet activity. Any data repair needs a targeted reconciliation.
- Local PostgreSQL recovery test passed: private snapshot/RLS, function restore, original admin grant restore, protected booking overload, removal of new native objects, preservation of post-snapshot wallet changes, and abort on unrelated function drift.

## Production environment configured

Verified saved in GitHub Environment `production`:

| Setting | Result |
| --- | --- |
| EXPO_PUBLIC_SUPABASE_URL | Live project URL |
| EXPO_PUBLIC_SUPABASE_ANON_KEY | Existing live publishable key, value never printed or committed |
| EXPO_PUBLIC_APP_ENV | production |
| Required reviewers | enabled, gkpagla selected |

Existing OTA secret values were not read. The public client key was read from the authenticated Supabase key page and entered directly into GitHub UI without outputting it. No password reset or plan upgrade.

Still unconfigured/unverified for build: Android signing secrets, Firebase build config, OTA URL inheritance and release branch/tag restrictions. GK enters FCM_SERVICE_ACCOUNT_JSON and NATIVE_PUSH_SECRET directly in live Supabase Edge Function Secrets. Both native-push and native-broadcast remain on the deploy list.

## Next apply preparation

Use staging/apply.sh's 24-file dependency order without connecting to staging. Implement the approved native booking names consistently in SQL, grants, SQL text patches and native adapters. Include a server-enforced native payout OFF gate; retain native booking/paid-chat/broadcast OFF. Do not switch off existing live web booking. The source files are not yet a reviewed production apply bundle.

Review the live-admin grant lock separately: applying its revocations unchanged can stop the existing live admin site calling its RPCs. Keep this consequence visible to GK before applying. A backup alone does not make that compatibility issue disappear.

With the GK-approved recovery package verified, perform the rollback dry-run required by GK's original checklist on the reviewed production SQL; avoid embedded COMMITs or external sends. On final apply, one transaction per reviewed file, stop at the first error and report the failing step; do not replay earlier commits blindly. Capture migration IDs/checksums to support resume.

## GK live smoke checklist (after approved apply/deploy)

1. Before a call, note Guest wallet balance, Listener balance and displayed audio/video rates. Use GK-approved test accounts and a short call, since a real call can charge money.
2. On the existing live website: login, make/answer/end a call, confirm expected connected duration and balance changes. Test the relevant free-minute state rather than assuming every call is paid. Compare against existing live billing rules.
3. Test instant audio and video calls, app in foreground/background/closed state, ring/answer/end and no stuck busy status.
4. Verify native booking, paid chat, payout and broadcast remain OFF on the server; existing live web booking continues unchanged.
5. Check existing live admin login and its usual read/write tools for permission regressions. No unapproved payout, top-up or wallet adjustment.
6. Before APK build, recheck repo visibility. It was public when inspected; ask GK to make it public only if it has become private and Actions budget is unavailable. No production APK build until GK's separate OK.

Only the approved recovery snapshot and GitHub environment settings have changed. No native rollout SQL, function deployment, auth setting, build, tag or release has been applied.

## Final rollout authorization and preparation

GK gave final approval for all 24 SQL files and both Edge deploys; stop on any error. Existing auth.users and auth.identities rows must remain byte-identical during each apply transaction. Production generator scripts/production/prepare.py preserves staging source files, renames all native booking RPCs, retains the existing live admin grants, and adds the missing server-side payout.native_enabled gate. Manifest pins exact prepared SQL hashes. All four native features are OFF.

The full 24-file live transaction dry-run ended in ROLLBACK successfully, including checks on existing auth rows and disabled flags. Native booking UI remains production-disabled; frontend consumers must use native-prefixed booking RPCs when that feature is separately enabled later.
