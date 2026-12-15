# Step 10: phone test on staging

Build: preview tag APKs (`.github/workflows/android-preview.yml`, `EXPO_PUBLIC_APP_ENV=sandbox`,
staging Supabase `pvizxlcggtmvzicrrjev`). Synthetic accounts only. Production is not touched.

## What the sandbox build talks to

| Feature | Backend in staging builds |
|---|---|
| Login, register, wallet, history, support, instant sessions | Same live RPCs (staging copy) |
| Incoming ringing (app closed/locked) | `native_push_register` + trigger + Edge Function `native-push` (needs Firebase secret in the APK) |
| V3 (consent, break, categories, topic) | `v3_*` RPCs, server flags decide |
| Booking | Real booking backend when server flag `calls.scheduled_bookings` is ON (it is, staging only); demo data when OFF |
| KYC | Server (`kyc_submit` / `kyc_my_status`, admin reviews at admin-web /kyc). Only name, date of birth, NID last 4 digits are sent; photos are not sent yet (no private bucket) |
| Payout accounts / payout requests / listener bio editor | Still on the phone (demo): no server functions yet. Real withdrawal = Wallet tab (live flow) |
| Terms / Privacy / Refund | `v3_public_policy` when installed (not yet on staging), else demo text with notice |

RPC check (2026-12-14): every RPC the apps call exists on staging with the right arguments and
`authenticated` execute, except `v3_public_policy` (legal pages branch not applied yet; app falls back).

## Checklist

Use two phones (Guest, Listener) or one phone + website.

1. Register Guest and Listener (BD number, 18+). Login with PIN, then fingerprint/app lock.
2. Admin: give Guest balance (admin-web wallet credit, with reason).
3. Listener: go ready (audio/video). Guest: start instant audio session → Listener rings → answer → talk 1–2 min → end. Check receipt and both wallets vs live rates.
4. Ringing: repeat 3 with the Listener app in background, swiped away, and phone locked (see `incoming-ringing.md` table). Needs the Firebase secret.
5. Break: Listener turns on Break → Guest list shows "বিরতিতে" and no request reaches the Listener.
6. Booking (Listener): add a free slot (≥10 min). Guest: book 10 min → balance drops by the full fee at booking.
7. Booking session: both join within 2 min of start; run to the end → auto disconnect; Guest charged started minutes, Listener paid connected seconds.
8. Booking no-show: Listener does not join for 5 min → Guest full refund, Listener 10% penalty → due shown in Listener payout screen (`booking_my_due`).
9. Admin: review the no-show (confirm/reverse with reason) at admin-web /bookings; reverse returns the penalty.
10. KYC: Listener submits KYC → admin-web /kyc approves → Listener KYC screen shows verified.
11. Sign out on Listener → Guest request must not ring that phone.
12. Note every wrong amount, crash or wrong Bengali text with a screenshot.
