# Referral tree

Prepared for the owner's 5% direct, 1% indirect, 12-month model. This implementation is not deployed. The new schema and both commission switches start OFF, with a zero budget. A recorded legal reference is an administrative record and cannot establish legal compliance. Obtain the required legal review and licences before enabling indirect commissions.

## Account experience

The signed-in menu opens রেফারেল ও আয়. Both account roles can invite Guest and Listener accounts, claim a code and view their own two-level network. This permits the requested mixed-role chains. No phone numbers, emails, balances or profile navigation are exposed in the tree. Invitations use the Android share sheet and a code which is entered after registration. Automatic app-install attribution is not included.

The account page has income, tree, example calculator and history tabs. Example amounts never write to wallets. Existing call earnings remain separate. The default worked example uses 10 direct and 50 indirect accounts, each contributing a hypothetical 1,000 taka monthly net pool, giving 500 taka direct plus 500 taka indirect when both rates are enabled. The page explicitly identifies the indirect figure as conditional.

## Calculation and review

- Default direct rate 500 basis points and indirect rate 100 basis points. Admin may lower these within their respective caps.
- An immutable parent is claimed within the existing 30-day registration window. The 12-month earning window begins when the referral code is claimed. The existing parent window also limits indirect eligibility. Later settings changes apply to new referral windows.
- Cycles, self-referral, blocked actors and duplicate attribution to the legacy programme are refused. The legacy referral flag must be OFF before enabling or accruing this programme.
- Paid, connected, closed `cash_dispatches` are supported, covering normal and direct calls. Booking settlements which do not use a charged cash dispatch are excluded. No booking billing or settlement function is replaced.
- Net pool equals settled charges minus listener earnings, refunds and configured direct paid-minute costs. Guest free-offer dispatches are excluded. Free calls without a charge generate no commission.
- If both call participants have qualifying referrals, split the same net pool equally between their referral paths. Each path pays at most 5% direct plus 1% indirect. Truncate fractional paisa. Referrers who are participants in that call are excluded. There is no third paid level.
- Admin explicitly accrues up to 200 eligible dispatches per batch, at least seven days after closure. This seven-day review delay is an implementation choice. No production cron or automatic wallet hook is installed.
- Accrual reserves the programme's lifetime budget for held and released rows. A budget shortage stops the batch before that dispatch and permits retry after funding. Dispatch processing and accrual are serialized. Each dispatch is evaluated once, so subsequently enabling indirect rates never retrospectively adds rewards to processed calls.
- Approval uses the existing `cash_post` bonus route once per ledger row, under a transaction lock and checked admin permission. Listener recipients require KYC. The server rechecks the net snapshot before release and refuses a changed refund/earning base. Admin may reject a held row. Existing released money is never silently debited.
- Refunds after a release require finance review and existing authorised adjustment procedures. This module does not promise automatic recovery of already released rewards. Device/account identity fraud requires the admin's review before approval.

## Admin

The separate admin branch adds `/referral-tree` with status, settings, legal reference, expense, budget, audit reason, accrual, approval/rejection and paginated ledger history. Changes require server-side `rewards.manage`; reads require `rewards.read`. All configuration and financial decisions have an append-only audit entry. The audit table has no public access.

Deploy the sandbox migration to a disposable project with the existing admin, growth and free-offer foundations, then verify both app roles and the admin against that project. No live SQL, APK build or OTA has been performed. Production rollout needs this backend and the admin control page as well as the app OTA. Keep switches OFF until operational and legal review is complete.

## Validation

`npm ci`, full root `npm run typecheck` and the 37 existing tests passed locally. `tests/referral-tree` runs isolated PGlite fixtures covering maths, duplicate releases, budget retry, two participant pools, legal-reference gating, KYC, refunds, cycles, privacy and permission failures. These fixtures do not substitute for a migration rehearsal against the current sandbox schema or physical-device review.
