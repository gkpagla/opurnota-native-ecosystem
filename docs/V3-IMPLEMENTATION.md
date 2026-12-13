# V3 implementation checkpoint

Batch 1 adds a dependency-free Guest, Listener and Admin development preview, task validation, contribution reward calculator and task status transitions. Run `node apps/v3-preview/server.mjs` on port 3100. No production credentials are used. Preview drafts are browser-local and are not published. It is a web preview, not an Android APK.

Shared core exports defaultFeatures, sessionCategories, serviceCopy, taskTypes, marketingReward, validateTask and nextTaskStatus. Amounts use integer paisa and basis points. All campaigns and cash rewards default OFF. Status helpers are pure client utilities, not server authorization or double-credit protection.

Pending implementation includes authenticated campaign APIs, transactional budget reservation, referral attribution and verification, reward ledger, RLS, real Supabase integration, legal document consent, native apps, secure calling and real-device verification. Current live settlement must remain authoritative. No example rate is a production default. Rewards must be disclosed. Satisfaction rewards must not pressure guests to extend paid sessions.

Legal drafts require accurate service disclosure. Session wording does not establish a licensing exemption. No claim of government approval or medical treatment is made.

## V3 backend foundation (sandbox)

Additive `growth` schema and `public.v3_*` RPCs for flags, categories, session topics, policy consent, report categories, badges and non-cash tasks. Sandbox only, money locked OFF. See docs/v3/backend-foundation.md.
