# Security review: main + open PR 13-20 (2026-12-14)

Scope: main @ de86b06 ar open PR 13, 14, 15, 16, 17, 18, 19, 20. Sudhu code porা hoyeche; kono prod/staging DB-te kichu chalano hoyni.

## Valo ja ache (thik ache)
- Repo-r kono branch/history-te secret nei (service-role key, keystore, google-services.json, Agora certificate, VAPID private key - kichui pawa jayni).
- Sob SECURITY DEFINER function-e `search_path = ''` set kora.
- Notun schema (admin_core, growth, safety, native_push) PUBLIC/anon/authenticated theke revoke kora; internal helper function gulo app call korte pare na.
- Audit log (admin_core.audit_log, growth.audit_log) UPDATE/DELETE/TRUNCATE trigger diye append-only.
- Reward release: `cash_post(..., 'bonus', reward_id)` + live UNIQUE(kind, source) + `FOR UPDATE SKIP LOCKED` → ek reward dui bar release hote pare na. Cash/referral flag RPC diye ON kora jay na.
- Agora/TURN token sudhu live backend theke Bearer diye ase; app-e kono certificate nei. API/Supabase URL https chhara accept kore na.
- Push Edge Function constant-time secret check kore; FCM payload-e sudhu dispatch id/media/expiry, kono personal data nei. Incoming-call Activity/Service gulo `exported=false`, tai onno app spoof korte pare na.

## Findings (severity onujayi)

### HIGH-1: Admin RBAC sudhu UI-te, server-e na (taka-r path)
- V3 money RPC (`v3_admin_release_due_rewards`, `v3_admin_settle_referral`, `v3_admin_set_task_reward`, `v3_admin_set_reward_settings`, `v3_admin_reverse_reward`, `v3_admin_review_task`, flag set) sudhu `growth.require_admin()` = `is_admin()` check kore. `rewards.manage` / `flags.manage` check kore na.
- Live `admin_adjust_cash` (wallet credit) ar `admin_review_cash` (deposit/withdrawal) o sudhu `is_admin()` dekhe. `wallet.adjust` / `payouts.manage` sudhu admin-web button lukay.
- Mane: "viewer" ba "support" role-er staff browser console theke direct RPC call kore taka credit/release korte parbe.
- Fix: (a) V3 RPC-te `admin_core.require('rewards.manage')` / `('flags.manage')` (sandbox, V3 thread). (b) Live money RPC-r jonno notun wrapper RPC (`admin_wallet_credit`, `admin_review_cash_rbac`) ja permission check + live RPC call + audit ek transaction-e kore; tarpor live RPC theke `authenticated` execute revoke. (b) live grant bodlay, tai GK-r alada prod OK lagbe.
- Ekhon jhuki kom jotokhon sudhu GK nije admin; kono staff admin add korar AGE eta thik korte hobe.

### HIGH-2: Wallet credit ar audit alada step (atomic na)
- admin-web age `admin_adjust_cash` chalay, tarpor client theke `admin_record_audit`. Audit fail korle taka jog hoye jay kintu log thake na; ar keu direct RPC call korle audit-i hoy na.
- Fix: HIGH-1(b)-er wrapper RPC-r moddhe audit likha.

### MEDIUM-1: Staff role na thakle admin = full owner
- `admin_permissions()`: `staff_roles`-e row nei emon je kono admin sob permission (staff.manage soho) pay. Notun admin add korle default full access.
- Fix: GK-ke explicit `owner` row diye seed kora, ar row na thakle default `viewer`.

### MEDIUM-2: Call cholakale puro app lock screen-er upore khola
- Session active thakle `setOverLockScreen(true)` 6 ghonta porjonto main activity-ke `showWhenLocked` kore. PIN lock thakleo phone hate pawa keu wallet/payout/profile tab-e jete parbe.
- Fix: lock screen-er upore sudhu call screen dekhano (keyguard locked thakle navigation/tab lukano), call shesh/screen change hole sathe sathe off.

### MEDIUM-3: Login session AsyncStorage-e (plain text)
- Supabase refresh token AsyncStorage-e. Rooted phone/backup theke chura jete pare.
- Fix: expo-secure-store diye storage adapter (boro value chunk kore). Ei PR-e `allowBackup: false` add kora holo (ADB/cloud backup-e token jabe na).

### MEDIUM-4: APK signing key PR build-e paowa jay
- `android-apk.yml` `pull_request`-e chole ar release keystore secret use kore. Repo-te push korte para je kono AI tool/branch workflow bodle key bair korte pare.
- Fix: signing step sudhu `workflow_dispatch` on `main` + GitHub Environment (required reviewer = GK); PR build debug-signed.

### LOW-1: Client audit entry jal kora jay
- `admin_record_audit` `account.*`, `rate.*`, `notice.publish` action-er jonno sudhu `is_admin()` dekhe; je kono admin bhul before/after diye entry likhte pare (source = 'client' chinho thake).
- Fix: protita action-er jonno matching permission (users.manage / rates.manage / notices.manage) require kora.

### LOW-2: Push token onno user-er nam-e niye neya
- `native_push_register` `ON CONFLICT (token)` e user_id bodle dey. Karo FCM token jana thakle tar ringing nijer dike ghurano jay (token gopon tai jhuki kom).
- Fix: token onno live session-er hole overwrite na kora, ba sudhu same user_id hole update.

### LOW-3: Admin web-e security header chilo na
- Clickjacking (admin page iframe-e) somvob chilo. Ei PR-e `frame-ancestors 'none'`, X-Frame-Options, nosniff, Referrer-Policy, HSTS add kora holo.

### LOW-4: Report flooding
- Session chhara-o Guest je kono Listener-ke report korte pare (din-e 1 bar per pair). Onek fake account diye kauke review queue-te thelte para jay. Threshold-e sudhu session-linked report gona ba account age/verified filter dewa bhalo.

## Ekhono review kora jayni (code nei)
- Booking ar payout server RPC (PR 19 sudhu mock). "Build booking server functions" thread-er code ashle: row lock (`FOR UPDATE`) diye double-booking/double-refund atkano, paisa integer, idempotency key, RBAC `bookings.manage`.
- KYC: PR 19 mock phone-e puro NID number rakhe, PR 14 server sudhu last 4 rakhe. Live adapter-e puro NID/chobi private bucket-e, phone-e cache na.
- Deep link: app-e ekhono kono URL handler nei (`scheme` sudhu declare). Pore add hole URL theke kono action (call accept, payment) direct na kora.
- Passkey/OTP login code ekhono ashe ni.
