# Booking Slots v1: server backend (sandbox only)

File: `supabase/sandbox/migrations/20261214030000_booking_backend.sql`.
Rules: `TASKS/booking-slots-v1-decisions.md` (BOOKING-DECISION-001..012 + OPEN-02/03/07, GK approved).
Ei file shudhu sandbox e chole. Staging/production e apply korte GK-er alada approval lagbe.

## Ki bodlay na

- Kono live table, constraint, policy, grant ba function bodlay na. Shudhu notun schema `booking`, `booking_private` ar notun `public.booking_*` / `public.admin_booking_*` RPC.
- Live wallet, `finish_call` (cash_close), top-up, payout logic same thake. Taka jay shudhu existing `support_private.cash_post()` diye, existing ledger kind diye, tai protiti wallet = tar ledger.
- Sob amount integer paisa. Coin kothao nei.
- Server flag `calls.scheduled_bookings` (growth.feature_flags) locked OFF. OFF thakle Guest/Listener RPC kaj kore na. Admin RPC kaj kore.

## RPC (app ar admin ja call korbe)

| RPC | Ke | Ki kore |
|---|---|---|
| `booking_rates()` | sign-in | Admin-set rate (`cash_rates`), audio/video, paisa |
| `booking_rules()` | sign-in | 10 min min, 1 min buffer, 2 min warning, +10 extension, 5 min no-show, 10% |
| `booking_save_slot(p_id, p_starts_at, p_ends_at, p_max_minutes, p_mode)` | Listener | slot create/edit (past, <10 min, overlap, max > slot, booked time bahire, video booking thakle audio-only — sob refuse) |
| `booking_remove_slot(p_id)` | Listener | booking na thakle delete; booking thakle refuse (Admin cancel lagbe) |
| `booking_slots(p_listener)` | Guest / Listener | open slot + `taken` window (kon guest seta dekhay na); Listener nijer slot dekhe |
| `booking_listeners()` | Guest | jader open slot ache |
| `booking_book(p_slot, p_starts_at, p_minutes, p_media)` | Guest | sob rule check, wallet theke taka kate ('charge'), rate freeze |
| `booking_extend(p_booking)` | Guest | shesh 2 min e +10 min, slot er bhitore, porer booking er upor na |
| `booking_heartbeat(p_booking)` | dujon | join (2 min age theke) + protiti ~10 s heartbeat. Connected time server mape: dujon-i 20 s er moddhe dekha gele time count. 5 min por Listener join refuse. |
| `booking_end(p_booking)` | dujon | ekhon shesh. Guest shesh = refund nei. Listener shesh = baki somoy refund, penalty nei, review e count. |
| `booking_tick(p_booking)` | dujon | somoy hole settle (countdown 0 hole app call kore) |
| `booking_my_bookings()` | dujon | nijer booking + settlement |
| `booking_my_due()` | Listener | baki penalty + kototuku adai holo |
| `booking_sweep()` | service_role (cron, protiti minute) ba Admin | due booking settle + instant call earning theke due adai |
| `admin_booking_overview()` | `bookings.read` | AdminBookingOverview shape (PR 14 admin page), epoch ms, paisa, + `names`, `recoveries` |
| `admin_booking_cancel(p_booking, p_reason)` | `bookings.manage` | reason must, Guest full refund, audit |
| `admin_booking_review_no_show(p_booking, p_decision, p_reason)` | `bookings.manage` | confirm / reverse (OPEN-07: penalty + already adai kora due ferot, baki due cancel, Guest refund thake), audit |
| `admin_booking_technical_refund(p_booking, p_loss_seconds, p_reason)` | `bookings.manage` | DECISION-010: verified technical loss, started-minute hishabe Guest ke baki ferot, ekbar-i |

PR 14 (`bookings.read/manage` permission) merge na hole: shudhu full-access admin (staff role nei, ba owner) admin booking RPC chalate pare.

## Settlement (shared-core `settleBooking()` er moto, test e mile dekha hoy)

- Listener 5 min er moddhe ashe nai, Guest ache: 5:00 e settle, Guest full refund, Listener 10% penalty (half-up).
- Dujon-i ashe nai: Guest refund nei, Listener pay nei, 10% penalty platform pay (OPEN-03).
- Listener late: Guest ready howar por theke Listener asha porjonto refund (OPEN-02). Guest late/no-show/age chole jay: refund nei.
- Listener age shesh kore ba connection chere dey ar Guest thake: baki somoy refund (listener/system loss).
- Listener pay = connected second × rate / 60, live er moto `(s × r + 30) / 60`.
- Penalty age Listener balance theke; na thakle `booking.dues` e baki. Porer booking earning theke sathe sathe adai; instant call earning theke `booking_sweep()` adai kore (finish_call bodlay na). Wallet e jotota ache tar beshi nay.

## Ledger contract (admin finance report er jonno)

| Kaj | user | kind | sign |
|---|---|---|---|
| reserve, extension | Guest | charge | − |
| refund (settle, admin cancel, technical) | Guest | refund | + |
| Listener pay | Listener | earning | + |
| platform share | null | platform | charge − earning |
| penalty, due adai, OPEN-07 ferot | Listener | adjustment | −/+ (same source e ulto 'platform' row) |

Protiti posting `booking.money_events(source, ledger_kind)` e thake (`cash_ledger.source` + kind). Data table: `booking.settlements`, `booking.dues`, `booking.due_recoveries`, `booking.events` (append-only), admin action `admin_core.audit_log` e o.

## Safety hook (PR 15 thakle)

`safety.is_blocked_pair` true hole slot lukano + book refuse; completed session e `safety.record_booking_session`; late / no-show / early end e `safety.record_conduct`; OPEN-07 reverse e oi no-show conduct void.

## Test

`tests/sandbox-e2e` journey `booking` (51 check) ekhon real DB e chole (mock na). Test clock `booking_private.now()` override kore. Prottek settlement shared-core `settleBooking()` er sathe mile dekha hoy. `E2E_ONLY=booking npm test`.

## App

`packages/native-ui/src/booking/live-adapter.ts` (`LiveBookingAdapter`). Default ekhono mock (`getBookingAdapter()`); staging approve hole `setBookingAdapter(new LiveBookingAdapter(supabase))`. Screen e heartbeat (~10 s) ar countdown 0 hole `tick` add korte hobe (step 9 calling er sathe).
