# Lifetime referral model

The owner approved lifetime direct 5% and indirect 1% commissions, a full mixed Guest/Listener tree and at most two paid levels. There is no legal-reference field or licence-related software gate. Software activation does not establish legal compliance.

## Attribution and invitations

Both account roles can invite Guest and Listener accounts. A referral link includes the role and a random referral code. Installed compatible apps retain the link code and prefill the registration form. New APK installations cannot recover a link clicked before installation through this JavaScript update. The share message therefore also includes the code, which can be entered during registration or through the account referral page.

The authenticated claim RPC assigns one immutable parent, refuses self-referrals/cycles/blocked actors and is idempotent when the same parent is submitted again. The existing 30-day registration claim window is retained. Legacy reward attributions cannot also join this programme. Membership never expires. Only sessions started after the relevant parent links were created qualify, including indirect links, so there is no retroactive downline credit.

## Earnings

Commission applies to platform income from completed charged normal/direct calls and completed paid bookings. A Guest deposit itself produces no commission. The base is settled charges minus listener earnings, refunds and the configured paid-minute direct expense. The rollout retains the current expense setting of zero. Free-offer dispatches, zero-margin and self sessions do not qualify. Existing call prices and listener session earnings remain unchanged.

Each participant's referral path independently earns 5% direct plus 1% indirect on the full net base. If both participant paths have two eligible beneficiaries, a 100 taka net pool produces 5 + 1 + 5 + 1 = 12 taka total. Fractional paisa are floored. A referrer who is a participant in that session is excluded. The third level and deeper are visible in the tree but do not earn from that session.

Accrual runs every five minutes via pg_cron in batches of up to 200 settled sessions at least one minute old, recording held commission. Admin can also run accrual manually. An optional lifetime budget may be configured; NULL means no cap. Insufficient budget defers the entire session and permits retry after funding. Immutable processing rows and serialized transactions prevent duplicate accrual.

Held commission is approved or rejected by an admin with rewards.manage and an audit reason. Listener recipients require the existing KYC check before release. Release rechecks the net snapshot and rejects changed amounts, then credits the existing main wallet once through cash_post with the bonus kind. A refund or earning adjustment that changes the snapshot requires finance review. Refunds after a wallet release require the existing authorised adjustment procedures; this module never silently debits released money.

## Accounts and Admin

Account menu রেফারেল ও আয় includes invitation sharing, balances, full descendant tree, a hypothetical monthly calculator and the latest 100 ledger entries. Phone numbers, email, private balances and profile navigation are excluded from the member tree. Calculator amounts never credit a wallet.

Admin replaces the previous Rewards & Referrals menu entry in its original position. The page has current switches, bounded percentage controls, direct costs, optional budget, full parent/member list with name search, commission accrual, approval/rejection and paginated history. Reads require rewards.read and all financial actions require rewards.manage on the server. Audit entries are private and append-only through the available RPCs.

## Verification and rollout

Root npm ci, monorepo typecheck and 37 existing tests pass locally. The isolated PGlite test suite checks lifetime eligibility, full trees, both participant paths (the 12% case), booking margin/refunds, duplicate credit, permission failures, KYC, privacy, budget deferral/retry and the indirect switch. This is synthetic verification; no two-device signup/call test has been performed.

The additive migration is initially kept under supabase/sandbox/migrations/20261219160000_referral_tree.sql and is applied to production only with the owner's explicit rollout authorisation. The standalone admin and native PRs are deployed together with the database before publishing runtime-1.0.2 app OTAs. The system and indirect switches are enabled only as specifically authorised by the owner.
