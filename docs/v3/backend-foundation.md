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
| `v3_feature_flags()` → key, enabled (for caller's role) | any | — |
| `v3_admin_feature_flags()`, `v3_admin_set_feature_flag(key, enabled, reason)` | admin (MFA) | — |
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

Default flags: `terminology.session_mode_v3` and `safety.community_policy_guard` ON (text only). Everything else OFF.

## Pending (owner decisions in the V3 integration plan)

Reward ledger, budgets, referral attribution, profit-protection SQL, wallet transfer (D1, D5, D6, D7, D11), category-aware dispatch (D2), Terms/Privacy/Refund text after legal review (D9).
