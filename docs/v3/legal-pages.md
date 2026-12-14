# Terms, Privacy, Refund pages (admin-edited) — 2026-12-14

GK: "Demo hisebe diye rakho. Admin panel thake edit er bebostha kore rakho, pore ami diye nibo."

## Ki ache
- **DB (sandbox only):** `supabase/sandbox/v3/008_policy_admin.sql`
  - Terms, Privacy, Refund-er **demo draft** (`is_demo = true`). Lekha shudhu live website-er About/Safety/Wallet-er line ar GK-r platform rules theke. Eta legal text na.
  - Demo kokhono publish hoy na (`demo_cannot_publish`), tai demo-r jonno user consent chaoa hoy na ar Terms version-o bodlay na.
  - `v3_public_policy(doc)`: login chara-o pora jay. Published version thakle seta, na thakle demo (is_demo = true).
  - Admin: `v3_admin_policies()`, `v3_admin_policy_version(doc, version)`, ar ager `v3_admin_save_policy` / `v3_admin_publish_policy`. Shob-e `settings.manage` permission, karon (reason) ar audit log lage.
- **Admin panel:** `apps/admin-web/app/(admin)/policies` ("Terms & Policies" menu). Tab: Terms / Privacy / Refund / Community. Edit, Preview, notun draft Save, tarpor Publish. Version list-e Demo / Draft / Live / Puraton dekhay.
- **Website:** `references/current-web/user/app/{terms,privacy,refund}`. RPC theke lekha pore. RPC na thakle ba kichu publish na hole demo lekha + "এটি ডেমো লেখা" notice dekhay. About, Safety ar Profile theke link ache. Deploy kora hoyni.
- **Apps:** Guest/Listener app ekoi `v3_public_policy` call kore page dekhabe (native thread-ke jananu hoyeche). Consent: `v3_current_policies` / `v3_consent_required` / `v3_accept_policy` (ager motoi).

## GK lawyer text kibhabe boshaben
1. Admin panel > Terms & Policies > Terms tab.
2. Lawyer-er lekha paste korun (paragraph-er majhe faka line), title theke "(ডেমো)" bad din.
3. "Notun draft save korun" (karon likhun) > check korun > "Publish" (karon likhun).
4. Publish holei website ar app-e notun lekha, ar 7 din por user-der abar agree korte bolbe (`policy.consent_gate` flag ON thakle).

## Live-e deoar age
- Migration 008 (ar 001-007, 002 grants) production-e apply korar jonno GK-r alada OK lagbe.
- Website deploy GK-r test + OK-er por.
