# V3 Owner Decisions (D1–D11)

Source plan: `docs/v3/integration-plan.md` section 7. Rule: money, reward, rate, policy and dispatch items wait for the owner. No code uses an OPEN item.

Checked against: GK clarification 2026-12-14 (all amounts in taka/paisa only; Admin controls rates), approved `gkpagla/kotha-bolar-platform@a1ff656:TASKS/booking-slots-v1-decisions.md` (BOOKING-DECISION-001–012), and GK platform rules.

## V3-D1 — Opportunity reward into the live wallet
- Question: Approved task/referral reward goes into the Listener's live wallet (new function posting `cash_ledger` kind `bonus` after Admin batch approval), or stays separate with a manual payout?
- Claude recommendation: Live wallet after Admin batch approval, reason + reward id in the note; live wallet rules unchanged.
- Owner answer (GK, 2026-12-14): Reward stays in a separate taka/paisa reward balance. After verification and the hold period complete, it is transferred once to the main wallet. Admin sets the reward amount, hold time and eligibility.
- Status: APPROVED (not built yet; cash flags stay locked OFF, sandbox only)

## V3-D2 — Category-aware dispatch
- Question: When a Guest picks a category, offer only to Listeners in that category (new dispatch function), or keep today's broadcast to all and only show the topic?
- Claude recommendation: Keep broadcast, show topic (built in PR 8, `v3_set_session_topic`). Revisit with data.
- Owner answer (GK approved): All available Listeners receive the request and see the Guest-selected topic.
- Status: APPROVED

## V3-D3 — Listener Break and live dispatch
- Question: How should Break stop offers without changing `cash_start_call`?
- Claude recommendation: Break = app stops presence ping (live rule then treats the Listener as offline) and shows Break separately.
- Owner answer (GK approved): Keep presence heartbeat active and display Break. Suppress incoming offers for Listeners on Break through explicit availability/dispatch filtering; stopping presence pings alone is not the approved implementation.
- Status: APPROVED

## V3-D4 — Category-wise rate
- Question: Different rates per service category?
- Answer: No. Sessions use the Admin-configured regular Audio/Video rates; Admin controls rates.
- Status: ANSWERED — by GK clarification 2026-12-14 (Admin controls rates) and BOOKING-DECISION-008 (Audio and Video use current Admin-configured regular rates).

## V3-D5 — Profit protection inputs
- Question: What counts as "Direct Service Expenses" (Agora, gateway, SMS…), and how many days of a referred Guest's usage count?
- Claude recommendation: Admin-set per-minute expense; 30-day window.
- Owner answer (GK approved): Use Admin-configured per-minute direct service expense. Count verified paid usage during 30 days from referred Guest registration. Exclude refunds, bonus/free balance and chargebacks from qualifying profit.
- Status: APPROVED

## V3-D6 — Reward amount
- Question: Fixed amount per task set by Admin, or Admin picks within the V3 range (e.g. ৳10–30)?
- Claude recommendation: Fixed per task; the range is a guideline.
- Owner answer (GK approved): Admin sets a fixed reward for each task. Lock the amount when the Listener accepts the task.
- Status: APPROVED

## V3-D7 — Listener sessions with own referred Guest
- Question: Does a Listener earn a referral reward when the referred Guest has sessions with that same Listener?
- Claude recommendation: No (collusion risk); qualify only through sessions with other Listeners.
- Owner answer (GK approved): Sessions between a referred Guest and their referring Listener do not qualify for referral rewards. Eligible sessions with other Listeners qualify.
- Status: APPROVED

## V3-D8 — Achievement bonus vs live monthly bonus
- Question: Does an achievement level carry a cash "performance bonus" next to the live monthly bonus (`admin_cash_bonus_round`)?
- Claude recommendation: Live monthly bonus unchanged; levels give badge + task access only, no cash, in phase 1.
- Owner answer (GK approved): Achievement levels grant badges and task access. Existing monthly bonus rules continue.
- Status: APPROVED

## V3-D9 — Terms/Privacy/Refund before legal review
- Question: Publish Terms, Privacy and Refund pages on the live web before legal review?
- Answer: No. Bangladesh legal review comes before production; drafts stay unpublished (`v3_admin_publish_policy` is a separate step).
- Status: ANSWERED — by GK platform plan ("Bangladesh legal review before production") and V3 section 11.
- Update (GK, 2026-12-14): Lawyer review is done. Publishing the reviewed Terms/Privacy/Refund text to the live site still needs GK's own test and OK. The reviewed text must come from GK; Claude does not write legal text.

## V3-D10 — Consent screen for existing users
- Question: When do existing users see the consent screen (`policy.consent_gate`)?
- Claude recommendation: One week after the Terms deploy, announced on the notice board first.
- Owner answer (GK approved): Announce the policy on the notice board for seven days after deployment. Then require existing users to consent at their next login or before starting a session.
- Status: APPROVED

## V3-D11 — Who can earn referral cash
- Question: Referral cash rewards only for KYC-verified Listeners?
- Claude recommendation: Yes.
- Owner answer (GK approved): Only KYC-verified Listeners may withdraw referral cash rewards. This approval is a withdrawal restriction; reward accrual eligibility is not additionally restricted by this answer.
- Status: APPROVED

## Implementation status (sandbox, 2026-12-14)
- Built in `supabase/sandbox/v3/003_rewards_referrals_consent.sql` (D1, D5, D6, D7, D10, D11) and `004_break_dispatch.sql` (D3). D2 and D8 needed no new code. Tests: `tests/v3-growth`. Nothing applied to production; cash and referral flags locked OFF. `004` replaces live `cash_start_call` and `cash_incoming` (one added Break condition each) and needs its own production approval.

## Notes from the 2026-12-14 clarification
- Every amount is taka (৳) stored as integer paisa. There is no other unit in apps, docs or data models.
- Rates are never hard-coded; V3 fee display reads live `cash_rates`.
