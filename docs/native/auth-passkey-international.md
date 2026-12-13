# Login: international number, fingerprint/face, passkey, OTP, 18+, duplicate account

Sob kichu **additive**. Live website-er phone + PIN login, `handle_new_user` trigger, live data — kichu bodlay ni.
Database part **sandbox-only**: `supabase/sandbox/migrations/20261216000000_account_guard.sql`. Production-e lagate GK-er alada OK lagbe.

## Ki ki notun

| Jinish | Kothay | Default |
|---|---|---|
| BD + international phone number | `packages/shared-core/src/phone.ts`, `packages/native-ui/src/phone-input.tsx` | International ON (Admin bondho korte pare) |
| Aangul-er chhap / face diye quick login | `packages/native-ui/src/quick-login.ts`, Login screen, Profile → "লগইন অপশন" | ON |
| Passkey login (live web-er moto Supabase passkey) | `packages/native-ui/src/passkey.ts` | **OFF** (niche setup lagbe) |
| Registration OTP (SMS) | Edge function `supabase/functions/registration-otp`, Register screen | **OFF** (Admin switch `auth.registration_otp_enabled`) |
| 18+ (jonmo tarikh) | Register screen + server trigger | Sobsomoy |
| Duplicate/fake account signal | `account_guard.device_signals`, `review_flags`, admin RPC | Shudhu review flag; auto-block OFF |

Switch gulo `growth.feature_flags`-e (ek-i flag store), tai Admin web-er Feature flags page-e automatic dekhabe.

## Phone number identity

- **Bangladesh:** `01XXXXXXXXX` → `01XXXXXXXXX@kothabolar.app`, password = SHA-256(`kothabolar:<phone>:<pin>`). Live-er sathe hubohu ek.
  `+8801…`, `8801…`, `008801…`, `1XXXXXXXXX`, Bangla digit — sob `01…`-e normalise hoy, tai ek manush sobsomoy ek-i account-e jay.
- **International:** `+<country code><number>` → identity `00<code><number>` (jemon `+44 7911 123456` → `00447911123456@kothabolar.app`). Password scheme same.
  `00…` ar `01…` kokhono mile na, tai kono purono account-er sathe clash nei. Profile-e phone `+447911123456` dekhabe.
- Picker-e Bangladesh age, tarpor Middle East, Malaysia, Singapore, UK, US/Canada, Europe, etc. "অন্য দেশ" diye je kono desh (`+code` soho).

## Fingerprint / face quick login

- PIN diye login-er somoy "পরেরবার আঙুলের ছাপ দিয়ে লগইন করব" tick thakle (ba Profile → লগইন অপশন-e PIN diye), app email + derived password **Android Keystore**-e rakhe (`expo-secure-store`, `requireAuthentication`). Phone-er fingerprint/face/screen lock pass na korle pora jay na.
- Server-e notun kichu jay na. PIN bodlale ba notun fingerprint add korle saved copy batil hoy, app bole "একবার পিন দিয়ে লগইন করুন".
- Age-er "অ্যাপ লক" (app kholar somoy lock) alada feature, thik age-er motoi ache.

## Passkey (OFF, GK-er setup lagbe)

App Supabase-er `auth.passkey.startAuthentication / verifyAuthentication` use kore, Android Credential Manager diye (`react-native-passkey`). Live web-er passkey-o ek-i account-e kaj korbe. Chalu korar age:

1. Passkey RP domain-e (live web-er domain) `https://<domain>/.well-known/assetlinks.json` file — `app.opurnota.guest` ar `app.opurnota.listener` package + release signing SHA-256 diye. **Eta live website-e file add, tai GK-er OK lagbe.**
2. Supabase Auth passkey settings-e Android origin (`android:apk-key-hash:<base64 SHA-256>`) allow kora. **Live auth config change — GK-er OK lagbe.**
3. Tarpor Admin → Feature flags → `auth.native_passkey_enabled` ON.

## Registration OTP (OFF)

- Admin `auth.registration_otp_enabled` ON korle: Register → "কোড পাঠান" → SMS code → verify → signup. Server trigger ticket chara signup nite dey na (live web signup-o, tai ON korar age web-eo OTP step lagbe).
- Code DB-te hash kore rakha, 3 min meyad, 60 s por resend, number-e din-e 5 bar, device-e 10 bar, 5 bar bhul hole lock. Sob Admin settings (`admin_account_guard_update_settings`, reason + audit soho).
- SMS provider: `SMS_PROVIDER=twilio` (+ `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM`) ba `sandbox` (SMS jay na). **Kon provider (BD SMS gateway na Twilio) ar khoroch — GK-er open decision.**
- `OTP_SANDBOX_ECHO=true` shudhu disposable sandbox-e: code response-e fere, tester SMS chara signup korte pare. Production-e kokhono na.
- Deploy: `supabase functions deploy registration-otp --no-verify-jwt` (registration-er somoy user signed-in na).

## Duplicate / fake account

- App Android ID-er SHA-256 hash pathay (raw ID na) — signup-e ar protita login-e (`account_guard_record_device`).
- Ek device-e `max_accounts_per_device` (default 1)-er beshi account → Admin-er jonno ekta open review flag (family-r shared phone hote pare, tai auto-ban na).
- Admin: `admin_account_guard_flags`, `admin_account_guard_resolve(id, 'dismissed'|'confirmed', reason)` (audit log-e jay). Confirm korle ban hoy na — live suspend flow diye admin nije korbe.
- `block_over_device_limit` ON korle limit-er beshi device theke notun signup bondho.
- Ek number-e ek account: `account_guard.phone_identities` (unique E.164), purono BD account backfill kora.
- KYC/NID diye duplicate dhora KYC thread-er kaj (PR 14), ekhane na.

## Test

- `packages/shared-core/src/phone.test.js` — BD sob format, live mapping hubohu, international, 18+.
- `tests/account-guard` (`npm install && node run.mjs`) — 21 check: migration additive (kono live object bodlay ni), live-web BD signup ager motoi, international, under-18, OTP (service role only, hash, cooldown, attempt lock, expiry, one-time ticket), device flag, admin reason + audit, device limit.
- Real phone-e test hoy ni (fingerprint, passkey, SMS).

## Baki

- Admin web-e duplicate flag ar account-guard settings page (RPC ready).
- Live web registration-e jonmo tarikh/OTP step (OTP ON korar age lagbe).
- Production apply: GK-er OK.
