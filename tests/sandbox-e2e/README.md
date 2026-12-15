# Sandbox end-to-end journeys (plan step 10)

Ei suite ekta throwaway local PostgreSQL e pura platform er "journey" gulo chalay, synthetic account diye. Kono production ba staging connection string neya hoy na, kono secret lage na.

## Ki load hoy

`supabase/staging/apply.sh` er ek-i order:

1. `tests/current-live-parity/production-schema-reference.sql` (live schema er read-only reference), identities, indexes, rates.
2. `supabase/sandbox/migrations/` er je file er naam `20261215` er age (admin foundation, rewards perms, operations, security hardening).
3. `supabase/sandbox/v3/` sob file, grants file sobar sheshe.
4. Baki sandbox migration (safety, account guard, finance, booking). Safety file V3 004 er replace kora `cash_start_call`/`cash_incoming` ke abar patch kore, tai V3 er pore ashte hobe. Run.mjs check kore duto function e Break ar blocked-pair, duto condition-i ache.
5. Live `security.sql` (row policy + grants), tarpor sandbox object gulor nijer privilege abar restore.

## Ki chalay

| Part | Ki check kore |
|---|---|
| live parity (unchanged) | `tests/current-live-parity` er 104 ta check, kono change chara. 104 na hole suite fail. |
| registration | signup (live `handle_new_user`), role escalation bondho, BD + international phone, 18+ consent, policy version, 7 diner consent timing (D10), blocked account |
| topup | Bangla digit e taka input, top-up request, Admin approve (MFA + reference), double tap / double approve e ekbar-i taka, withdrawal reserve + refund |
| instant | ring → answer → connect → hang up live RPC diye; Guest started-minute, Listener per-second; app er preview (shared-core) ar server ledger paisa porjonto mile; free daily minute; balance cap; low-balance warning; rate change; blocked; Break |
| booking | Booking Slots v1, real sandbox booking backend (`20261216010000_booking_backend.sql`) e Guest/Listener/Admin hishebe, protiti settlement shared-core er sathe mile: slot, min 10 min, 1 min buffer, Admin cancel, reminder, extension, sob settlement case: BOOKING-DECISION-001..012, OPEN-02, OPEN-03, OPEN-07, no-show penalty, due, due recovery, Admin reversal |
| flags | 5 ta money flag locked OFF, kono RPC diye ON hoy na; kill switch, role, rollout; app resolver ar server ek-i uttor dey; maintenance mode |
| rbac | owner/finance/support role, MFA, reason, append-only audit log, live rate change, suspension, wallet adjustment |
| rewards | V3 reward balance (D1, D6, D11) ar referral (D5, D7): task → held → 7 din por ekbar wallet e; reverse; KYC chara referral payout hoy na |
| payout | Listener payout server (`20261217000000_listener_payout.sql`): bKash/Nagad/bank account, KYC chara na, suspend hole na, booking bokeya rekhe, notun account 24 ghonta hold, ৳100-৳50,000, 3 ta open, cancel, Admin approve/paid/batil (karon + audit), TrxID ekbar, finance report |
| security | OTP ghonta-r cap (SMS pumping), live admin write RPC staff-er jonno locked, checked wrapper permission + audit |
| final | sob journey er por protiti wallet = tar ledger er jogfol |

Booking journey real DB e chole: test clock (`booking_private.now()`) override kore, flag `calls.scheduled_bookings` sandbox e simulated ON kore, sesh e abar lock. Details: `docs/booking/backend.md`.

Cash/referral flag locked. Reward journey te shudhu sandbox e superuser `UPDATE` diye "SIMULATED APPROVAL" kora hoy, sesh e abar lock kora hoy. Production e eta kono RPC diye possible na (flags journey proof dey).

## Known issues

Jei rule ekhono code e meet hoy na, sheta `KNOWN-ISSUE` hishebe print hoy, count hoy na, kintu suite green thake jate onno regression dekha jay. `E2E_STRICT=1 npm test` dile egulo fail korbe. Fix hoye gele line ta nijei bolbe "known issue now fixed".

## Chalano

```
cd tests/sandbox-e2e
npm ci
npm test                       # sob
E2E_ONLY=booking,rewards npm test   # shudhu kichu journey (live parity sobsomoy chole)
```

Node 22.18+ ba 24 lage (TypeScript source shorashori load hoy, `ts-hooks.mjs` diye; build ba root `npm install` lage na). Root hishebe chalale data folder `postgres` user ke deya hoy.

## Ja cover hoy na

Asol Supabase Auth/JWT signature, Edge Functions, Realtime, push delivery, Agora media, Android phone behaviour (ringing, lock screen, fingerprint). Phone er jonno: `docs/testing/phone-test-checklist.md`.
