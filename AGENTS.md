# Rules for every AI working on this repository

These rules apply to every AI tool (Claude, Google AI Studio / Gemini, Codex, and others). Read this file and AI-Handoff-Checkpoint.md before changing anything.

## Scope

- Work only in this repository: github.com/gkpagla/opurnota-native-ecosystem. Do not read or write any other repository.
- The owner writes in Bengali/Banglish. Reply with short Banglish updates.

## How to save work (Git)

1. Never export a full-repo ZIP to be copied over the repository. A full ZIP is based on an old snapshot and silently deletes newer work.
2. Push changes to a new branch (for example `native/<short-topic>` or `web/<short-topic>`), then open a pull request into `main`. Do not push directly to `main`.
3. If the tool cannot push, give only the files that changed, with their full paths, plus a short note listing what changed. Do not include unchanged files.
4. One topic per branch. Native app work and website work go in separate branches.
5. Add one short entry to AI-Handoff-Checkpoint.md in the same branch: what changed, what was tested, what is pending.
6. Never commit secrets: `.env`, signing keys (`*.jks`, `*.keystore`), `google-services.json`, service-account files, Supabase service-role keys, Agora certificate, VAPID private key, TURN API token. Only empty names go in `.env.example`.

## Where things live

- `apps/guest-app` (role a, `app.opurnota.guest`) and `apps/listener-app` (role b, `app.opurnota.listener`): Android apps.
- `apps/admin-web`: admin panels (Next.js web + PWA).
- `packages/shared-core`, `packages/native-core`, `packages/feature-flags`: shared logic used by the apps.
- `references/current-web/`: the live website source (user and admin). Native work must not edit these files. Website changes there go to production through a separate, owner-approved deployment.
- `tests/current-live-parity`: database rule tests. Do not change expected financial results to make a test pass.

## Safety

- Live financial rules, rates and user data are authoritative. Do not change billing, wallet, payout, bonus or rate logic without the owner's explicit approval for that specific change.
- Native development uses a disposable Supabase sandbox and synthetic accounts, never production.
- Do not use AI-generated photos of people as real listener profiles.

## Before opening a pull request

Run from the repository root:

```
npm ci
npm run typecheck
npm test
```

All must pass. The "Native packages typecheck" GitHub workflow runs the same checks on every pull request.
