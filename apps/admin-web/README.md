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
- Feature flags + kill-switch (Registration OTP default OFF), Maintenance mode, Terms version, Audit log, Staff roles (RBAC): notun additive migration `supabase/sandbox/migrations/20261214000000_admin_foundation.sql` lage.

Proti sensitive change-e karon (reason) lage ar audit log-e jay. Live RPC-er pore audit entry panel likhe (`source = client`), notun RPC nije likhe (`source = rpc`).

## Test

- `npm run typecheck` ar `npm test` (repo root).
- `cd tests/admin-foundation && npm ci && npm test`: live schema reference-er upor migration chalay, 12 ta check.
