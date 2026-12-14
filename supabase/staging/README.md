# Staging database (Supabase)

- **Staging project:** `pvizxlcggtmvzicrrjev` (Supabase-e nam "supabase-beige-fountain"). Shudhu nokol (synthetic) user ar nokol taka.
- **Live project:** `vjtiidrjhlscirhwcufa`. Ei script live-e kokhono chole na: URL-e live ref thakle ba staging ref na thakle `apply.sh` thame jay.

## Ki kore
`apply.sh`:
1. Prothombar: purono khali prototype table (profiles, wallets, coin_packages ...) muche fele, tarpor live schema reference (`tests/current-live-parity`) load kore, parity test-er motoi. Kono table-e data thakle thame jay.
2. Live-e ache kintu reference-e nei: sign-up trigger (`on_auth_user_created`) ar Realtime table.
3. Protibar: `supabase/sandbox` theke je migration ekhono deya hoyni, shudhu sheta deya hoy, ei order-e: admin foundation (20261214*), V3 (grants shesh-e), tarpor baki migration (safety, account guard, finance, booking), tarpor push. V3 004 instant-session function puro bodlay, ar safety file tar upor block check jog kore, tai V3 age. Smoke check eta pore check kore.
4. `staging_meta.applied`-e protita file-er checksum thake. Deya file pore bodlale run thame jay: notun migration file likhte hobe.
5. Protibar: V3 grants, nokol rate (shudhu jodi kono rate na thake), booking sweep cron (protiti minute), tarpor ekta chhoto summary.

Money flag-gulo (cash reward, referral, scheduled booking ityadi) OFF ar lock thake. ON korte GK-er alada OK lagbe.

## Kivabe chole
GitHub Actions workflow **Staging database** (`.github/workflows/staging-db.yml`):
- `main`-e `supabase/sandbox/**` ba `supabase/staging/**` bodlale nijei chole.
- Actions tab theke haate-o chalano jay ("Run workflow"; `dry_run` dile shudhu dekhay ki deya hobe).

## Ekbar set korte hobe (GitHub → Settings → Secrets and variables → Actions)
**Secret**
- `STAGING_DB_URL`: Supabase dashboard → staging project → **Connect** → **Session pooler** connection string, `[YOUR-PASSWORD]`-er jaygay database password diye. (Direct connection GitHub-e chole na, karon oita shudhu IPv6.)

**Variables** (APK build ei gulo dhore staging-er sathe connect kore)
- `EXPO_PUBLIC_SUPABASE_URL` = `https://pvizxlcggtmvzicrrjev.supabase.co`
- `EXPO_PUBLIC_SUPABASE_ANON_KEY` = staging-er publishable key (`sb_publishable_...`, Supabase → Project Settings → API Keys). Eta public key, secret na.
- `EXPO_PUBLIC_APP_ENV` = `sandbox`

## Local-e test
`tests/sandbox-e2e` same file same order-e ekta local Postgres-e chalay. Staging-e deyar age sheta green thaka dorkar.
