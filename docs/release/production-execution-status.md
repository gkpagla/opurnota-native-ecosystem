# Production execution status — 2026-12-16

This status supersedes the earlier approval status in production-readiness.md.

## Authorization and hard stop

GK approved the booking conflict list and distinct native RPC names, and explicitly authorized including the three live function replacements (cash_start_call, cash_incoming, presence_reachable) in the production rollout. Both native-push and native-broadcast remain in scope. Do not ask again for that same function-change authorization.

Application is still BLOCKED: no full schema + data backup has been created or verified. GK cannot make the backup; the agent must first establish a secure pg_dump connection or an equivalent verified backup. SQL connector access alone is not a PostgreSQL connection credential. Do not reset the live password or upgrade the plan to work around this.

Read-only dashboard findings:

- Live project Backups page says the Free Plan does not include project backups. No available scheduled backup was shown.
- Session pooler connection is displayed with a password placeholder; the actual database password is not retrievable there.
- This executor has neither pg_dump/psql nor any of the checked live database connection/password environment variables available. Provision the client and a secure existing credential before attempting a dump. Never print the credential or put it in command arguments, PRs or logs.
- GitHub production environment has only CLOUDFLARE_API_TOKEN and OTA_CODE_SIGNING_PRIVATE_KEY secrets, and CLOUDFLARE_ACCOUNT_ID as an environment variable. Required reviewers is unchecked; deployment branches/tags have no restriction. Read-only inspection; no settings changed.

## Recovery artifact prepared

[20261216-live-call-functions.sql](../../supabase/production/rollback/20261216-live-call-functions.sql) contains the actual pg_get_functiondef snapshots captured from live before any change, with definition digests. It restores those three function bodies only. It is NOT a full rollback of 24 SQL files, new triggers, grants, cron jobs, wallet changes or user data. Restoring it without reviewing new integrations could leave inconsistent behavior.

No snapshot or rollback SQL has been executed. If live definitions change before apply, refresh this capture. Before posting, the captured bodies were reviewed for embedded credentials; none were present.

## Configuration GK must arrange (values stay out of chat)

In GitHub Environment production:

- Variables: EXPO_PUBLIC_SUPABASE_URL (live project), EXPO_PUBLIC_SUPABASE_ANON_KEY (live public client key), EXPO_PUBLIC_APP_ENV=production. Confirm OTA_UPDATES_URL is available through environment or repository variables; it was absent from the environment itself.
- Required reviewer: gkpagla. Restrict deployment branches/tags according to docs/release/README.md before release.
- Android signing secrets: ANDROID_KEYSTORE_BASE64, ANDROID_KEYSTORE_PASSWORD, ANDROID_KEY_ALIAS, ANDROID_KEY_PASSWORD.
- Firebase build config: LISTENER_GOOGLE_SERVICES_JSON_BASE64 (current workflow uses one file covering all four IDs).

GK enters FCM_SERVICE_ACCOUNT_JSON and NATIVE_PUSH_SECRET directly in live Supabase Edge Function Secrets. No FCM key is requested in chat. Do not deploy either function before the approved database sequence and required runtime setup are ready.

## Next apply preparation

Use staging/apply.sh's 24-file dependency order without connecting to staging. Implement the approved native booking names consistently in SQL, grants, SQL text patches and native adapters. Include a server-enforced native payout OFF gate; retain native booking/paid-chat/broadcast OFF. Do not switch off existing live web booking. The source files are not yet a reviewed production apply bundle.

Review the live-admin grant lock separately: applying its revocations unchanged can stop the existing live admin site calling its RPCs. Keep this consequence visible to GK before applying. A backup alone does not make that compatibility issue disappear.

After a full backup has been made and verified, perform the rollback dry-run required by GK's original checklist on the reviewed production SQL; avoid embedded COMMITs or external sends. On final apply, one transaction per reviewed file, stop at the first error and report the failing step; do not replay earlier commits blindly. Capture migration IDs/checksums to support resume.

## GK live smoke checklist (after approved apply/deploy)

1. Before a call, note Guest wallet balance, Listener balance and displayed audio/video rates. Use GK-approved test accounts and a short call, since a real call can charge money.
2. On the existing live website: login, make/answer/end a call, confirm expected connected duration and balance changes. Test the relevant free-minute state rather than assuming every call is paid. Compare against existing live billing rules.
3. Test instant audio and video calls, app in foreground/background/closed state, ring/answer/end and no stuck busy status.
4. Verify native booking, paid chat, payout and broadcast remain OFF on the server; existing live web booking continues unchanged.
5. Check existing live admin login and its usual read/write tools for permission regressions. No unapproved payout, top-up or wallet adjustment.
6. Before APK build, recheck repo visibility. It was public when inspected; ask GK to make it public only if it has become private and Actions budget is unavailable. No production APK build until GK's separate OK.

No database write, function deployment, auth change, build, tag, release or production environment change has occurred.
