# APK release guide (GK-er jonno, Banglish)

Ei guide-e ache: signing key banano, GitHub-e secret rakha, beta/production release, OTA update, download page.
Kono key ba password kokhono repo-te, chat-e ba kono AI-ke deben na.

## 1. Ek nojore

| Jinis | Kothay |
|---|---|
| Signed APK build | `.github/workflows/android-release.yml` (tag ba Actions button) |
| PR test APK (debug-signed, user-der jonno na) | `.github/workflows/android-apk.yml` |
| OTA (choto JS update) | `.github/workflows/ota-update.yml` |
| Version niyom | `packages/shared-core/src/app-release.ts` |
| App-e "notun version" check | `packages/native-ui/src/app-update.tsx` |
| Download page (deploy kora hoyni) | `apps/download-page/index.html` |

## 2. Version niyom

Tag diye version thik hoy:

- `guest-v1.0.0-beta.1`, `guest-v1.0.0-beta.2` ... = Guest beta
- `guest-v1.0.0` = Guest production
- `listener-v1.0.0-beta.1`, `listener-v1.0.0` = Listener (Shrota)

versionCode nije hisab hoy: `major*1000000 + minor*10000 + patch*100 + (beta number, production hole 99)`.
Tai `1.0.0-beta.3` (1000003) < `1.0.0` (1000099) < `1.0.1-beta.1` (1000101). Ek version number dui bar use kora jabe na.

Beta app alada package (`app.opurnota.guest.beta`, `app.opurnota.listener.beta`), nam-er sathe "বেটা" thake, sandbox server-e chole.
Tai tester-er phone-e beta ar asol app pashapashi thakte pare, beta kokhono asol app-ke overwrite korbe na.

## 3. Signing key banano (ekbar, nijer computer-e)

> 2026-12-14: GK-er onurodhe key already banano hoyeche, project Library-r `release-keys/` folder-e ache (keystore + password README). Notun banate hobe na; shudhu backup + step 4.


Java (JDK 17) install thakle Terminal/Command Prompt-e:

```
keytool -genkeypair -v -storetype PKCS12 -keystore opurnota-release.keystore -alias opurnota -keyalg RSA -keysize 4096 -validity 10000
```

- Password chaibe: shokto password din (20+ okkhor). Key password chaile same password din.
- Nam/organization: "Opurnota", country code "BD".

**Khub joruri:** ei file + password harale ar kokhono app update deya jabe na (user-der app uninstall kore notun kore install korte hobe).
Tai 2-3 jaygay backup rakhun (password manager, encrypted USB, offline). Repo ba Google Drive-er open folder-e na.

Certificate fingerprint dekhun (pore lagbe):

```
keytool -list -v -keystore opurnota-release.keystore -alias opurnota
```

`SHA256:` line-ta copy korun.

Base64 banan (GitHub secret-er jonno):

- Mac/Linux: `base64 -i opurnota-release.keystore | tr -d '\n' > keystore.b64.txt`
- Windows PowerShell: `[Convert]::ToBase64String([IO.File]::ReadAllBytes("opurnota-release.keystore")) > keystore.b64.txt`

Secret-e boshano hoye gele `keystore.b64.txt` delete kore din.

## 4. GitHub-e environment ar secret (ekbar)

Security-r jonno signing secret **repository secret na**, **environment secret** hobe. Environment-e GK-er approval lagbe,
tai keu branch-e workflow bodle key churi korte parbe na.

1. Repo → Settings → Environments → **New environment** → `beta`. Arekta → `production`.
2. Duitatei:
   - **Required reviewers**: `gkpagla` tick din (approve na korle build shuru hobe na).
   - **Deployment branches and tags** → "Selected branches and tags" → add `main`, tag `guest-v*`, tag `listener-v*`.
3. Duita environment-ei ei **Environment secrets** din:

| Secret | Ki |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | `keystore.b64.txt` er pura lekha |
| `ANDROID_KEYSTORE_PASSWORD` | keystore password |
| `ANDROID_KEY_ALIAS` | `opurnota` |
| `ANDROID_KEY_PASSWORD` | key password |
| `EXPO_TOKEN` | (OTA chaile) expo.dev → Access tokens |

Pore push notification (Firebase) jog hole `google-services.json`-o eki vabe environment secret hobe.

4. **Environment variables** (secret na, public value):

| Variable | `beta` | `production` |
|---|---|---|
| `EXPO_PUBLIC_SUPABASE_URL` | sandbox project URL | live project URL |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` | sandbox publishable key | live publishable key |
| `EXPO_PUBLIC_APP_ENV` | `sandbox` | `production` |
| `EXPO_PUBLIC_API_BASE_URL` | (khali rakhle opurnota.app) | (khali rakhle opurnota.app) |
| `ANDROID_CERT_SHA256` | step 3-er SHA256 | same |

Workflow nije check kore: beta kokhono production server-e point korbe na, ar production build-e `EXPO_PUBLIC_APP_ENV=production` lagbe.

5. Repo-level **Variables** (Settings → Secrets and variables → Actions → Variables):
   - `DOWNLOAD_BASE_URL`: public APK storage-er URL, jemon `https://downloads.opurnota.app` (section 7 dekhun). Na thakle APK shudhu GitHub Release-e thakbe.
   - `GUEST_EAS_PROJECT_ID`, `LISTENER_EAS_PROJECT_ID`: OTA chaile (section 6).

Age theke repository-level `ANDROID_*` secret thakle delete kore din.

6. **Tag ruleset** (keu jeno nijer branch-er commit-e release tag push korte na pare): Settings → Rules → Rulesets →
   New ruleset → **New tag ruleset** → Target tags: `guest-v*` ar `listener-v*` → Restrict creations, Restrict updates,
   Restrict deletions tick → Bypass list-e shudhu `gkpagla` (ar GitHub Actions app, jate Actions button-e tag hoy) → Active.

## 5. Release kora

**Sohoj upay (button):** Actions → **Android release** → Run workflow → branch `main` →
tag likhun (jemon `guest-v1.0.0-beta.1`) → notes (Bangla, app-e dekhabe) → Run.
Tarpor "Review deployments" → Approve. ~25-40 minute-e build hobe.

Approve korar age dekhe nin: run-er commit `main`-e ache kina (run page-e commit link → "main" branch label), ar tag-ta apni ba apnar Actions button-i baniyeche. Na hole Reject.

**Force update:** `min_supported_version_code`-e versionCode din. Er niche-r shob install-e "update korun" screen asbe, app cholbe na.
Shudhu joruri hole (jemon security bug) use korun. Shadharon update-e `0` rakhun (choto "notun version" card dekhabe).

Build-e ja hoy: typecheck + test → Expo prebuild → release key diye sign → signature ar versionCode check (debug key hole fail) →
GitHub Release (beta hole pre-release) e APK + `.sha256` + `latest.json` → `DOWNLOAD_BASE_URL` storage set thakle sekhaneo upload.

GitHub Release hocche shob APK-er master copy. Repo private, tai GitHub Release link public user-ra download korte parbe na; public download-er jonno section 7.

## 6. OTA update (choto JS fix, notun APK chara)

Expo EAS Update diye. Lagbe:

1. expo.dev-e account → duita project: `opurnota-guest`, `opurnota-listener`. Project ID gulo `GUEST_EAS_PROJECT_ID` / `LISTENER_EAS_PROJECT_ID` variable-e din.
2. `EXPO_TOKEN` environment secret.
3. Project ID set korar **por** je APK build hobe, shudhu tatei OTA kaj korbe.

Pathano: Actions → **OTA update** → tag (je installed version-ke update korben, jemon `guest-v1.0.0-beta.1`) + ki bodlalo → Run → approve.
Update shudhu oi exact version-er install-e jabe. App porer bar khulle notun code chole; app-e "এখনই চালু করুন" card-o ase.

Niyom: native code, permission, app.json, notun native package bodlale OTA na, notun APK. Taka/billing logic bodlano OTA-o owner approval chara na.

## 7. Public download: Cloudflare R2 (`downloads.opurnota.app`)

GK 2026-12-14-e R2 approve korechen. APK ~40-60 MB, Cloudflare Worker-e 25 MB-er beshi file rakha jay na, tai R2 bucket.
R2 free tier: 10 GB storage, download (egress) free. Ei setup-e live website-er kichu bodlay na.

**Step 1: Bucket**
1. dash.cloudflare.com → R2 Object Storage (prothom bar hole "Purchase R2 / Enable", free plan-e card chaite pare, 10 GB porjonto bill hoy na).
2. **Create bucket** → nam `opurnota-downloads` → Location: Automatic → Create.

**Step 2: Public domain**
1. Bucket → Settings → **Custom Domains** → Connect Domain → `downloads.opurnota.app` → Continue → Connect.
   (opurnota.app-er DNS Cloudflare-e thaklei eta kaj kore. Na thakle amake bolun, bikolpo bolbo.)
2. Status "Active" hote koyek minute lage. `r2.dev` public URL on korben na.

**Step 3: CORS** (download page jeno `latest.json` porte pare)
Bucket → Settings → CORS Policy → Add/Edit → ei JSON paste:

```
[
  {
    "AllowedOrigins": ["https://opurnota.app", "https://www.opurnota.app"],
    "AllowedMethods": ["GET", "HEAD"],
    "AllowedHeaders": ["*"],
    "MaxAgeSeconds": 3600
  }
]
```

**Step 4: API token** (shudhu ei bucket-e likhte parbe)
1. R2 Object Storage page → **Manage R2 API Tokens** (ba "API" → Manage API tokens) → Create API token.
2. Permissions: **Object Read & Write**. Specify bucket: **shudhu `opurnota-downloads`**. TTL: Forever.
3. Create korle 3ta jinis dekhabe, ekbar-i: **Access Key ID**, **Secret Access Key**, ar **S3 endpoint**
   (`https://<account-id>.r2.cloudflarestorage.com`). Copy kore nijer password manager-e rakhun.

**Step 5: GitHub-e boshano**
- Repo → Settings → Environments → `beta` ar `production` duitatei **Environment secrets**:
  - `DOWNLOADS_S3_ACCESS_KEY_ID` = Access Key ID
  - `DOWNLOADS_S3_SECRET_ACCESS_KEY` = Secret Access Key
- Repo → Settings → Secrets and variables → Actions → **Variables** (repository):
  - `DOWNLOADS_S3_ENDPOINT` = S3 endpoint (sheshe bucket nam chara)
  - `DOWNLOADS_S3_BUCKET` = `opurnota-downloads`
  - `DOWNLOAD_BASE_URL` = `https://downloads.opurnota.app`

Ekhon theke protiti release-e APK + `.sha256` + `latest.json` bucket-e `<guest|listener>/<production|beta>/` folder-e jabe,
ar app-er "notun version" check oikhan theke porbe. `DOWNLOAD_BASE_URL` set korar **por** build kora APK-gulo-i check korte parbe.

**Download page** `apps/download-page/index.html` ekhono deploy kora hoyni. opurnota.app/download-e live korar age GK-er alada OK lagbe
(live web-e notun route). Beta tester-der jonno: `opurnota.app/download?channel=beta`.
Shoja link-o deya jay (Facebook post-e): `https://downloads.opurnota.app/guest/production/latest.json` theke `apkUrl`.

## 8. Phone-e prothom test

1. Beta release → APK phone-e install (Settings → "unknown apps" permission shudhu browser-ke).
2. Login, call, wallet `docs/testing/phone-test-checklist.md` (PR 17) onujayi.
3. Porer beta (`-beta.2`) release → app khulle "notun version" card asche kina dekhun.
4. Sob thik hole production tag.
