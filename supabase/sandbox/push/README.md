# Native incoming-session push (sandbox)

Makes a session request ring on the listener's Android phone like a normal call, even when the app is closed or the phone is locked, as long as the listener is signed in.

Flow: `cash_offers` insert → trigger `native_push.notify_offer` → Edge Function `native-push` → FCM high-priority data message → app `CallMessagingService` → `IncomingCallService` (call-style notification, full-screen lock-screen screen, phone ringtone + vibration). Answer opens the app, which accepts with the normal live RPCs.

## Setup (sandbox)

1. Firebase project (owner): add Android app `app.opurnota.listener`, download `google-services.json`, create a service account key with Firebase Cloud Messaging.
2. GitHub secret `LISTENER_GOOGLE_SERVICES_JSON_BASE64` = base64 of `google-services.json` (CI writes it at build time; never commit it).
3. Supabase function secrets: `FCM_SERVICE_ACCOUNT_JSON`, `NATIVE_PUSH_SECRET` (random). Deploy `supabase/functions/native-push` with JWT verification off (it checks the Bearer secret itself).
4. Vault secrets: `opurnota_native_push_url` (function URL), `opurnota_native_push_secret` (same random value).
5. Apply `001_native_push.sql` to the sandbox only.

## Production

Needs the owner's OK: it adds a trigger on `public.cash_offers` and replaces `support_private.presence_reachable` (adds the native-device branch). Nothing about money or dispatch order changes.
