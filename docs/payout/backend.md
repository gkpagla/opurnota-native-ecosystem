# Listener payout server (sandbox)

Migration: `supabase/sandbox/migrations/20261217000000_listener_payout.sql`. Sandbox/staging only; production needs GK's OK.
Live withdrawal (`cash_request` / `admin_review_cash`) bodlay na; eta native app-er jonno alada, kora path.

## Rule (server-e check hoy)
- KYC: Admin switch (`payout.settings.kyc_required`), shuru-te OFF (GK 2026-12-15: ekhon optional). Admin web `/app-payouts` theke karon diye ON korle KYC approved chara request/approve/paid hoy na, ar pore revoke hole paid kora jay na.
- Suspend/bondho account request korte pare na, paid-o hoy na.
- Booking bokeya (open due) rekhe deya hoy: request <= wallet - bokeya (shared-core `checkPayout` er moto).
- Shorbonimno ৳100, ek request-e shorbochcho ৳50,000, eksathe 3 ta open request. Notun account 24 ghonta por use (phone churi hole protection). Finance egulo `admin_payout_set_settings` diye bodlate pare (karon + audit).
- Account: bKash / Nagad (01XXXXXXXXX), bank (8-20 digit, 9 digit routing, bank + branch). Max 5 ta. Notun account jog hole Listener-ke message jay.
- Payment din live payout calendar (10, 20, 30 tarikh). TrxID 4-40 okkhor, ek madhyome ek TrxID ekbar.

## Taka
Sob paisa (bigint). Shudhu live `support_private.cash_post`:
- request: Listener `withdrawal` -paisa (source = request id)
- batil / Listener cancel: Listener `refund` +paisa (same source)
- paid: ledger-e kichu na (taka age-i reserve)
Live `UNIQUE(kind, source)` double reserve/refund atkay.

## Admin
- `payouts.read`: queue dekhe, account number lukano. `payouts.manage`: full number, approve / paid / batil.
- Protiti kaj-e karon, row lock, `admin_core.audit_log` ek transaction-e. Nijer payout nije review kora jay na.
- Queue-te KYC nam vs account nam, booking bokeya, onno Listener ek-i number use kore kina (fraud signal) dekhay.
- Admin web: `/app-payouts`. Finance report (`admin_core.withdrawal_requests` view) live + app payout duto-i gone.

## RPC
Listener: `payout_my_accounts`, `payout_add_account`, `payout_remove_account`, `payout_my_summary`, `payout_my_requests`, `payout_request(id, account, paisa)`, `payout_cancel`.
Admin: `admin_payout_requests`, `admin_payout_approve`, `admin_payout_mark_paid`, `admin_payout_reject`, `admin_payout_settings`, `admin_payout_set_settings`.

Test: `tests/sandbox-e2e/journeys/08-payout.mjs` (19 check).
