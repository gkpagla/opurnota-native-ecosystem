# Opurnota Admin (Next.js web + PWA)

Step 4 "Admin foundation". Live admin (admin.opurnota.app, `references/current-web/admin`) ekhono production-e cholche; ei app ta notun admin, sandbox-e test hobe.

## Chalano

```
cp apps/admin-web/.env.example apps/admin-web/.env.local   # sandbox Supabase URL + anon key din
npm ci
npm run dev --workspace=apps/admin-web                      # http://localhost:3100
```

Kono default Supabase project nei, tai env na dile production-e connect hoy na.

## Ki ache

- Login: email + password + TOTP MFA (live admin-er moto, `is_admin()` aal2 chay).
- Light/Dark/System theme, Serene Mint & Deep Ocean Teal.
- Users & Listeners, user detail, suspend/verify: live RPC (`admin_cash_users`, `admin_user_profile`, `admin_set_account_suspended`, `admin_set_user_verified`).
- Rates: live `admin_set_cash_rate` / `admin_set_listener_rate`, same validation. 20% guard shudhu info (GK decision baki).
- Notice board: live `group_announcements`.
- Feature flags + kill-switch (Registration OTP default OFF): ek-i flag store `growth.feature_flags` (V3, PR 8), RPC `v3_admin_feature_flags` / `v3_admin_configure_feature_flag`. Money flag locked OFF.
- Terms version: V3 `growth.policy_documents` theke (read-only ekhane).
- Rewards & Referrals (V3 D1, D5, D6, D7, D11): reward ledger (held/released/reversed, release ready, reverse), task review + task cash reward, referral list + hishab + settle, reward settings (hold, window, expense/min, share %). PR 8-er `003` ar `005` RPC lage. Permission `rewards.read` / `rewards.manage` (Owner, Finance).
- Bookings (Booking Slots v1, PR 9 adapter-er admin method): shamner booking, admin cancel (verified karon, guest full refund), listener no-show confirm/reverse (BOOKING-OPEN-07), penalty due, early end. Booking server function (`admin_booking_overview`, `admin_booking_cancel`, `admin_booking_review_no_show`) ekhono nei; na thakle page notice dekhay, sandbox-e "Demo data" button ache (browser-e thake, kichu save hoy na).
- KYC: listener `kyc_submit` (18+, NID/passport/birth certificate/driving licence, shesh 4 character), admin queue, approve/reject/revoke karon shoho (`20261214020000_admin_operations.sql`). Approve/revoke `growth.kyc_verified_listeners` (V3) sync kore. Document photo storage staging-e (step 8).
- Payouts & deposits: live `admin_cash_requests`; review hoy `admin_review_cash_checked` wrapper diye (payouts.manage + karon + unchanged live `admin_review_cash` + audit, ek transaction-e). Withdrawal-e KYC badge; KYC baki thakle extra confirm (server block GK approval-er por).
- Wallet credit (Guest): `admin_wallet_credit` wrapper (wallet.adjust + karon + unchanged live `admin_adjust_cash` + audit, ek transaction-e), ek request id (double credit hoy na).
- Security hardening (`20261214030000_admin_security_hardening.sql`): prothom Owner set howar por role chara admin = Viewer; client audit-e matching permission lage. Live RPC theke direct execute revoke kora GK-r alada approval chara hobe na.
- Notun permission: `bookings.read/manage`, `kyc.read/manage`, `payouts.read/manage`, `wallet.adjust`. Payout ar wallet shudhu Owner/Finance.
- Maintenance mode, Audit log (admin + growth log eksathe), Staff roles (RBAC): notun additive migration `supabase/sandbox/migrations/20261214000000_admin_foundation.sql` lage.

Proti sensitive change-e karon (reason) lage ar audit log-e jay. Live RPC-er pore audit entry panel likhe (`source = client`), admin RPC nije likhe (`source = rpc`), V3 RPC growth log-e likhe (`source = growth`).

## Test

- `npm run typecheck` ar `npm test` (repo root).
- `cd tests/admin-foundation && npm ci && npm test`: live schema reference-er upor migration chalay (19 check). `supabase/sandbox/v3` thakle V3 migration-o load kore aro 4 check (mot 23) chalay (ba `V3_SQL_DIR=<dir>`).
