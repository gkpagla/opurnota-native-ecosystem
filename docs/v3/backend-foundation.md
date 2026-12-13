# V3 backend foundation (sandbox only)

Files: `supabase/sandbox/v3/001_growth_foundation.sql`, `002_growth_grants.sql`. Tests: `tests/v3-growth` (`npm ci && npm test`).

**Not applied to production.** Applying it needs the owner's explicit OK for this migration. It is not in `supabase/migrations`, so `supabase db push` will not pick it up.

## Live safety

- No ALTER, trigger, foreign key or grant change on any live table or function. Rows that point at live rows (`profiles`, `cash_dispatches`, `reports`) are checked inside the RPCs.
- No money. No reward ledger, budget, referral payout or wallet write. `opportunity.cash_rewards_enabled` and `opportunity.referral_rewards_enabled` are `locked_off` and cannot be enabled by any RPC. Tasks only allow `reward_kind` `none` or `badge`.
- Test runner loads the live schema reference, applies the migration, then runs the unchanged 104 live parity/security checks plus the V3 checks.

## Tables (`growth` schema, no client grants, RLS on)

`feature_flags`, `audit_log` (append-only), `service_categories` (13, `scheduled_friendly` inactive until booking), `listener_categories`, `session_topics`, `policy_documents`, `policy_consents`, `report_details`, `achievement_levels`, `listener_levels`, `tasks`, `task_participations`.

## RPCs (all `authenticated`, SECURITY DEFINER, blocked accounts rejected)

| RPC | Who | Flag |
|---|---|---|
| `v3_feature_flags()` → key, enabled (final answer for this user), min_app_version | any | — |
| `v3_admin_feature_flags()`, `v3_admin_set_feature_flag(key, enabled, reason)`, `v3_admin_configure_feature_flag(key, enabled, rollout_percent, allowed_roles, min_app_version, kill_switch, reason)` (NULL keeps value) | admin (MFA) | — |
| `v3_service_categories()` | any | — |
| `v3_admin_set_category_active(id, active, reason)` | admin | — |
| `v3_set_my_categories(ids text[], primary text)`, `v3_my_categories()` | listener | `categories.listener_profile_tags` |
| `v3_listener_tags(listener_ids uuid[])` → category_ids, primary, level_code | any | `categories.guest_discovery_filter` (level needs `achievements.listener_tiers`) |
| `v3_set_session_topic(dispatch_id, category)` | guest who owns the open dispatch | `categories.guest_discovery_filter` |
| `v3_session_topic(dispatch_id)` | guest, listener or offered listener | — |
| `v3_current_policies()`, `v3_accept_policy(doc, version, age_confirmed)` | any | — |
| `v3_admin_save_policy(doc, title, body, audience, reason)` → version, `v3_admin_publish_policy(doc, version, reason)` | admin | — |
| `v3_tag_report(report_id, category)` | reporter | — |
| `v3_admin_set_listener_level(listener, level, reason)` | admin | — |
| `v3_opportunity_tasks()`, `v3_start_task(task)`, `v3_submit_task(task, proof, usage_consent)`, `v3_appeal_task(task, text)` | listener | `opportunity.centre_enabled` |
| `v3_admin_save_task(...)`, `v3_admin_task_queue()`, `v3_admin_review_task(participation, approve, reason)` | admin | — |

Errors are raised as `feature_off:<key>`, `admin_required`, `listener_only`, `account_blocked`, `reason_required`, `flag_locked_off`, `task_full`, `invalid_transition…` and similar, so apps can map them to Bangla messages.

`growth.feature_flags` is the single flag store (agreed with the admin thread, PR 7): same columns as the admin foundation (`rollout_percent`, `allowed_roles`, `min_app_version`, `kill_switch`) plus `locked_off`. Server gate = enabled AND NOT kill_switch AND role allowed AND user inside rollout (stable hash per user). Policy versions (`policy_documents`) are the Terms version source.

Seeded flags: the 9 V3 keys plus all 17 native registry keys (26). `terminology`, `safety` and the native UX/call keys follow registry defaults (ON); `auth.registration_otp_enabled` and everything else OFF. Locked OFF: cash rewards, referral rewards, `calls.scheduled_bookings`, `gamification.badges_streaks`, `wallet.tips_additive`.

## Pending (owner decisions in the V3 integration plan)

Reward ledger, budgets, referral attribution, profit-protection SQL, wallet transfer (D1, D5, D6, D7, D11), category-aware dispatch (D2), Terms/Privacy/Refund text after legal review (D9).
