# Admin Broadcast push (staging only, switch OFF)

Backend only. The admin screen is built separately (ChatGPT task) and must call these RPCs.

- Migration: `supabase/sandbox/migrations/20261219000000_admin_broadcast.sql`. Function: `supabase/functions/native-broadcast`.
- Audience: all Guest apps or all Listener apps, logged in or not (token table has no user id). No user opt-out.
- Admin RPCs (permission `notices.manage`, reason + audit on every change): `admin_broadcast_settings`, `admin_broadcast_set_settings(enabled, min_gap_minutes, reason)` (`settings.manage`), `admin_broadcast_create(id, audience 'guest'|'listener', title<=60, body<=300, image_url https, scheduled_at|null, reason)`, `admin_broadcast_cancel`, `admin_broadcast_list`.
- Send now: after `create` with `scheduled_at = null`, the screen calls `supabase.functions.invoke('native-broadcast', { body: { id } })`.
- Scheduled: run `supabase/staging/broadcast-timer.sql` once (pg_cron + vault `opurnota_native_broadcast_url`).
- Frequency limit: `min_gap_minutes` per audience (default 60). Switch `enabled` default OFF.
- App: `useBroadcastRegistration` registers the FCM token at startup and asks Android 13 notification permission. Guest app now includes `@opurnota/call-native` for the token; it needs google-services.json (same file, all 4 package ids) at build.
- Owed by GK: function secrets `NATIVE_PUSH_SECRET`, `FCM_SERVICE_ACCOUNT_JSON`, deploy `native-broadcast`; one new APK (Guest gets Firebase for the first time).
