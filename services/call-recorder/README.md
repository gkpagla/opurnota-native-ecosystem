# Call recorder (test, off by default)

Flow: both apps show the admin notice text and call `call_recording_ack`; then an app calls `POST /start {callId}`.
The worker checks the user (Supabase JWT), asks `call_recording_begin` (switch ON + notice set + both acked), then starts
Agora **Cloud Recording** (composite mp4, audio-only for audio calls, both sides mixed for video) writing to private R2.
`POST /stop {callId}` at call end. Cron (5 min) finds the uploaded files, records them, and deletes them 1 hour later.
`GET /download?id=...` streams a file only to an admin passing `admin_call_recording_download` (settings.manage, audited).

GK must set up (none exists yet):
1. Agora console: enable **Cloud Recording** for the project; create REST Customer ID + Secret.
2. Cloudflare: R2 Standard bucket `opurnota-call-recordings` (private). Create an R2 **S3 API token** (Object Read & Write).
3. Worker secrets: `AGORA_APP_ID`, `AGORA_APP_CERTIFICATE` (same as admin Agora page; if you switch Agora there, update here too),
   `AGORA_CUSTOMER_ID`, `AGORA_CUSTOMER_SECRET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_ACCOUNT_ID`,
   `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_ANON_KEY`.
4. Apply `live-sql/44_call_recordings.sql` (rollback file beside it). Then `npm i && npx wrangler deploy` here.

Untested: Agora vendor 11 (S3-compatible custom endpoint) with R2, and instant calls only (booking calls not covered).
