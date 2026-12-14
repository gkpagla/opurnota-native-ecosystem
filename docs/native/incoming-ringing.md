# Listener incoming-session ringing (phone-call style)

Owner rule (GK, 2026-12-13): when a Listener is signed in, a new session request must ring like
a WhatsApp / normal phone call even if the app is closed, in the background or the phone is
locked. The Listener must not need to keep the app open.

## How it works

1. Guest starts a session → live `cash_start_call` inserts a row in `public.cash_offers` (unchanged).
2. Sandbox trigger `native_push.notify_offer` (`supabase/sandbox/push/001_native_push.sql`) calls
   Edge Function `native-push` with the Listener's signed-in device tokens.
3. `native-push` sends a **high-priority FCM data message** (TTL = time left on the offer).
4. On the phone, `@opurnota/call-native` (`packages/call-native`, Kotlin):
   - `CallMessagingService` starts `IncomingCallService` (foreground service, type `phoneCall`).
   - The service shows a `CallStyle` notification with **Answer / Decline** and a
     **full-screen intent** → `IncomingCallActivity` (shows over the lock screen, turns screen on).
   - `Ringer` plays the phone ringtone in a loop + vibration (respects silent / vibrate mode).
   - Request expires or the guest cancels → `session_closed` push stops ringing, shows "missed".
5. Answer → the app opens and answers through the live `cash_reserve_call_answer` /
   `cash_confirm_call_answer` flow. Decline → live `cash_answer_call(false)`. Billing is unchanged.
6. App open in the foreground → the in-app incoming screen rings (same Ringer), no notification.
7. Sign out → the token is removed (`native_push_unregister`) and ringing stops. Tokens are tied to
   the auth session, so an ended session also stops ringing.

`support_private.presence_reachable` gets one added OR branch: a Listener with a signed-in native
app counts as reachable (like web push today). This is what lets a Listener with the app closed
still receive requests.

## Setup GK must do (no secrets in git)

1. Firebase project → Android app `app.opurnota.listener` → download `google-services.json`.
2. GitHub secret `LISTENER_GOOGLE_SERVICES_JSON_BASE64` = base64 of that file (CI writes it at build).
   Firebase project `opurnota-5a2bd` already has all 4 ids (guest, listener, both `.beta`), so one
   file serves test APKs and signed beta/production. Signed Listener builds fail without it.
3. Firebase service account JSON → Supabase Edge Function secrets (see
   `supabase/sandbox/push/README.md`), plus the vault URL/secret.
4. Sandbox first. **Production apply (trigger on `cash_offers` + `presence_reachable` change) needs
   GK's explicit OK.**

## Android limits (cannot be fully fixed in code)

- Android 13+: notification permission must be allowed (the app asks).
- Android 14+: "full-screen notifications" may need manual allow → the ready card opens settings.
- Xiaomi/Redmi/POCO, Oppo, Vivo, Realme, Samsung etc.: battery saver / autostart can block pushes.
  Listener must allow **Autostart** and set battery to **No restrictions** (ready card links there).
- Secure lock (PIN/fingerprint): the call screen shows over the lock; video may still ask to unlock.
- Answering from a fully closed app takes a few seconds to open; the request must still be valid.
- Phone off / no internet / Do Not Disturb with calls blocked → no ring (same as WhatsApp).
- iOS is not covered (iOS uses the web PWA).

## Phone test checklist (sandbox, synthetic accounts)

Run on at least one Samsung and one Xiaomi/Oppo/Vivo phone, Android 13 and 14.

| # | State of Listener phone | Expected |
|---|---|---|
| 1 | App open, foreground | In-app incoming screen, ringtone + vibration |
| 2 | App in background (home button) | Full-screen call / heads-up with Answer/Decline, rings |
| 3 | App swiped away (closed) | Same as 2 |
| 4 | Screen locked (no PIN) | Screen turns on, call screen over lock, rings |
| 5 | Screen locked (PIN/fingerprint) | Call screen over lock; Answer opens session |
| 6 | Silent mode | No sound, full-screen still shows |
| 7 | Vibrate mode | Vibration only |
| 8 | Answer from 2–5 | App opens, session connects, timer runs, billing same as live |
| 9 | Decline from 2–5 | Ringing stops, guest sees declined, nothing charged |
| 10 | Guest cancels while ringing | Ringing stops, "missed" notification |
| 11 | Request expires (no answer) | Ringing stops, "missed" notification |
| 12 | Listener signed out | No ring |
| 13 | Notification permission denied | Ready card shows warning |
| 14 | Battery restricted / autostart off (OEM) | Note result; ready card guidance shown |
| 15 | Phone restarted, app not opened | Rings (FCM wakes app) — note OEM result |
| 16 | Two requests close together | Only one rings at a time; second follows live dispatch rules |

Server tests: `cd tests/native-push && npm ci && npm test` (applies the SQL on the live schema
reference, checks session rule, trigger, presence branch).
