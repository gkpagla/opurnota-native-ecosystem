# Opurnota handoff

## Read first

Owner wants concise Banglish updates and complete relevant tests. Read targeted functions using search. Never dump lockfiles, whole migration histories or archived references into chat.

## Product decisions

Guest Android and Listener Android will be signed APKs distributed from opurnota.app and Facebook links. Admin is Next.js web plus installable PWA. iOS initially uses the web PWA. Guest role a, Listener role b. New UI/UX and additional features are welcome. Existing current live behavior, financial rules and data are authoritative. Treat local snapshots as evidence requiring verification, not automatic proof of deployed rules.

## Current development state

Native source from the separate AI development conversation is not yet imported. The app and package directories are planned structure only. Import the latest verified native source before claiming a buildable app or enabling APK releases.

Current web source is archived under references/. Keep archives out of AI context. Extract locally and read relevant functions only. Main user and admin source lives in two separate apps. Supabase migrations overlap. Do not blindly replay them.

## Hosting transfer

User and Admin Workers deployed on Cloudflare. Nameservers changed, zone and HTTPS certificate active. Login, Guest registration and Admin pages returned HTTP 200 through Cloudflare. Following explicit owner authorization, the production push sender now points to https://opurnota.app/api/push with a new Vault webhook. Real-device delivery remains unverified. The existing Supabase database and financial rules are preserved. New Web Push keys are configured in Cloudflare. Existing devices require notification setup again. Runtime encryption smoke check passed.

## Safeguards

Native development uses a disposable backend and synthetic accounts. Production modifications require owner authorization for the specific task. A staging hostname sharing production Supabase is not isolated. Keep secrets out of commits, logs and AI messages. Current financial rule discrepancies and prior proposals require owner review before implementation. Never infer company identity, legal mandates, prices or free-time policies from marketing text.

## Next developer action

Import latest native source, update this checkpoint with verified changes, then build monorepo, disposable sandbox and parity tests. Keep all existing features. Plan Agora renewal, TURN refresh, native incoming calls, wallet reconciliation and admin permissions against verified current rules. Update test status and missing requirements after every step.
