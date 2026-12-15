# Security review: payout server, passkey/OTP, deep link, admin RBAC (2026-12-15)

Scope: main @ b72cd0f + ei branch-er notun payout server. 2026-12-14 review-e "ekhono review kora jayni" chilo emon 3 ta jinish ar HIGH-1 RBAC gap. Sudhu code ar local test DB; staging/live-e kichu chalano hoyni.

## Ki fix holo (ei branch-e)

### Payout server (notun, `20261217000000_listener_payout.sql`)
Design-e-i jhuki gulo atkano:
- Taka sudhu live `cash_post` diye, live `UNIQUE(kind, source)` thakay ek request-e dui bar reserve ba dui bar ferot somvob na. Wallet row lock diye eksathe dui request-e balance-er beshi tola jay na.
- KYC: GK-r decision (2026-12-15) ekhon optional; Admin switch ON korle KYC approved chara request/payment na, revoke hole paid na. Account suspend hole sobsomoy paid na.
- Note: KYC OFF thakle churi kora account theke taka tola atkay 24 ghonta account hold + notice; KYC ON kora jhuki aro komay.
- Booking bokeya rekhe deya hoy (server ar app ek-i hisab).
- **Phone churi / account takeover**: chor notun bKash number jog kore taka tulte parbe na: notun account 24 ghonta hold, ar account jog holei Listener-ke message. (Admin hold 0-168 ghonta bodlate pare.)
- Admin: `payouts.manage` + karon + audit ek transaction-e; nijer payout nije review kora jay na; viewer account number lukano dekhe; onno Listener ek-i number use korle queue-te sotorko badge.
- Test: journey 08 (19 check).

### OTP (registration SMS)
- **MEDIUM (fixed): SMS pumping / toll fraud.** Edge Function sign-in chara khola. Limit chilo sudhu per number (din-e 5) ar per device (device hash app nijei pathay, na pathale limit nei). Keu hajar ta alada number (beshi kore bidesh-er dami number) diye SMS bill baraite parto. Fix: `20261217000100_otp_global_limits.sql` - ghonta-y shob milie 300 ta, bidesh-er number-e 20 ta (Admin bodlate pare, settings.manage + karon). Limit-e app "একটু পরে আবার চেষ্টা করুন" dekhay.
- **LOW (fixed): sandbox code echo.** `OTP_SANDBOX_ECHO` bhul kore live project-e set hole code response-e chole jeto. Ekhon live project (vjtiidrjhlscirhwcufa) URL hole echo kokhono hoy na.
- Thik ache: code 6 digit, hash kore rakha, 3 minute meyad, 5 bar bhul = sesh, ticket 15 minute ekbar-i use, signup trigger ticket check kore.

### Passkey
- **MEDIUM (fixed): khola phone theke passkey jog.** Login kora phone hate pele keu nijer passkey jog kore pore jokhon khushi login korte parto. Ekhon passkey jog korar age PIN abar dite hoy (fingerprint quick login-er moto).
- Thik ache: WebAuthn yachai Supabase server kore; app-e kono secret nei. Fingerprint login-er PIN Keystore-e (biometric chara pora jay na, notun fingerprint jog hole bati hoy).

### Deep link
- Thik ache: app-e kono URL handler nei; Supabase `detectSessionInUrl: false`, tai link diye session/login dhokano jay na. `opurnota-guest://` / `opurnota-listener://` sudhu declare kora.
- APK update link sudhu `https://` manifest theke; Android nije signature mil na hole install korbe na.
- Niyom (pore link add korle): URL theke kono kaj (call accept, payment, payout) sorasori na; sudhu screen khola, kaj user-er tap + server check-e.

### Admin RBAC (2026-12-14 HIGH-1 / HIGH-2 sesh)
- **HIGH (fixed on sandbox/staging): live admin RPC sudhu `is_admin()` dekhto.** `20261217000200_admin_rbac_live_rpcs.sql`:
  - Checked wrapper: `admin_set_rate_checked` (rates.manage), `admin_set_suspended_checked` / `admin_set_verified_checked` (users.manage), `admin_cash_requests_checked` (payouts.read), `admin_cash_set_bonus_tier_checked` (rates.manage), `admin_cash_bonus_round_checked` (award = wallet.adjust), `admin_group_message_checked` (notices.manage), `admin_agora_settings_checked` (settings.manage). Protita: permission + karon + live RPC + audit ek transaction-e. Age theke: `admin_wallet_credit`, `admin_review_cash_checked`.
  - Live write RPC (`admin_adjust_cash`, `admin_review_cash`, rate, suspend, verify, block, close, bonus, group message, agora) ar full-number queue (`admin_cash_requests`, `admin_payout_queue`) theke `authenticated` execute revoke. Ekhon owner-o console theke sorasori call korte pare na; sob kaj wrapper diye, audit soho.
  - Admin web (rates, user page, payouts) wrapper-e switch kora.
  - Test: journey 09 (support/viewer/owner sorasori call 42501, wrapper permission, audit). Ager known issue "karon chara wallet adjustment" ekhon fixed.

## Ja baki (GK-r decision / OK lagbe)
1. **Live-e same revoke** (production grant change): live admin site (admin.opurnota.app) ekhono live RPC sorasori call kore. Age live admin site-ke wrapper-e nite hobe, tarpor revoke. Eta GK-r alada OK chara hobe na. Jotokhon sudhu GK admin, jhuki kom; kono staff add korar AGE korte hobe.
2. **Table read (LOW-MEDIUM, live):** live row policy `cash_wallets`, `cash_ledger`, `cash_requests` je kono admin-ke sob row porte dey (viewer/support-o browser theke account number ar ledger porte pare). Live policy bodlano GK-r OK lagbe; fix hobe RESTRICTIVE policy (payouts.read / users.read).
3. **PIN 6 digit (live design):** login password PIN theke banano, tai online guess-er bipokkhe sudhu Supabase rate limit. Live behaviour, bodlai ni. Pore: login-e failed attempt lock ba captcha.
4. Account enumeration: registration-e "already_registered" bole dey number-e account ache kina. Normal UX-er jonno rakha; jhuki kom.
