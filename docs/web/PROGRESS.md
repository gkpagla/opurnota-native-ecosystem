# Web version of the Guest + Listener apps — progress note

Goal (GK, 2026-12-21): opurnota.app should look and work exactly like the APKs. Android apps stay untouched
(no OTA, no APK build, no native-behaviour change). Same live Supabase.

## How it works
- `apps/web-app` = Expo web build of the existing screens (`packages/native-ui`, `apps/guest-app`, `apps/listener-app`).
- Native-only parts are swapped for browser versions in `apps/web-app/shims` (see `metro.config.js`):
  Agora native -> Agora Web SDK, ringing service -> WebAudio ringtone + Notification, SecureStore -> localStorage,
  fingerprint/passkey/OTA -> hidden/no-op. No file under `packages/` or the Android apps was changed.
- `App.tsx`: one login for everyone; signed-in users land in the app of their account role (a/b); signed-out users get a Guest/Listener switch.
- Deploy test link: Actions -> "Web app deploy (test link)" -> worker `opurnota-web-test` (separate from opurnota.app).
  `worker/index.js` forwards `/api/*` to https://opurnota.app (avoids CORS).

## Done
- [x] web-app workspace, shims, metro config, typecheck OK, `expo export --platform web` bundles OK, onboarding screen renders in Chromium.
- [x] Deploy workflow + worker for the test link.

- [x] Closed-tab ring: `public/sw.js` + `src/WebPush.tsx` reuse the live site's push server (/api/push + save_push_subscription). Listener sees an "enable notifications" bar; iPhone needs Add to Home Screen. PWA manifest added.

## Left
- [ ] GK checks the test link (login, home, chat, booking, wallet, call with a second device).
- [ ] Known limits: listener presence pauses while the tab is hidden; iPhone Safari call audio needs a real test; push needs the browser's notification permission.
- [ ] After GK OK: put it on opurnota.app (new worker with a service binding to old `opurnota-user-staging` for /api/*; keep old web as backup).

## Going live (2026-12-21, GK: "live kore din, test lagbe na")
- Workflow "Web app live (opurnota.app)": action=deploy builds + deploys worker `opurnota-web`, switches the hostnames of the old
  worker `opurnota-user-staging` to it, smoke-tests (/api/push, index) and switches back by itself if that fails.
- action=rollback = old web back in one step. The old worker/source is never changed.
- `opurnota-web` passes /api/*, /_next/*, /.well-known/*, /terms /privacy /refund /about /safety /admin to the old worker through a
  service binding with the original request, so APK calls to opurnota.app/api/* behave exactly as before.
- Old web sessions (localStorage `sb-...-auth-token`) are picked up by the new app, so people stay logged in.

## State 2026-12-21 evening (stopped to save limit)
- Live switch run 50804023651 failed safely (Cloudflare error 100116: hostname already a custom domain of the old worker); old web stayed. Fix pushed:
  the PUT now sends `override_existing_origin: true` (also on the switch-back, so rollback works).
- Registration rules like the old site (GK): one login page for Guest + Listener; login shows ONLY Guest registration; Listener registration on its own
  address `/register/listener` (Guest: `/register` or `/register/guest`). Implemented in `apps/web-app/App.tsx` + optional `initialRoute` prop of OpurnotaApp (web only, Android unchanged).
- DONE 2026-12-21 late: OnboardingGate keeps the registration start (startRoute). LEFT: merge, run "Web app live" -> deploy (production approval), check opurnota.app, rollback ready.

## 2026-12-21 night: APK-rule parity on web (PR after 155)
- Web is "always active": a hidden tab keeps the presence ping, incoming-call polling and token refresh (APK rule: online = logged in + network). A closed tab/browser still goes offline after the server's 12-minute window (no FCM on web).
- /terms /privacy /refund /about /safety open the in-app pages (same as APK, text from the admin policy store); worker no longer passes them to the old worker (old returned 404 for terms/privacy/refund).
- Device record says `web` instead of `android` for web sign-ins (server already allows it).

## 2026-12-29: website visitors can call before registering (GK)
- Plain visit of opurnota.app (home, or an ad click on /login with fbclid/utm) -> the visitor page opens with NO account and one small public call (is the switch on). Only when a call button is tapped a throw-away Guest account is created (`visitor-<id>@opurnota.app`, user_metadata.visitor=true,
  profile phone `visitor-...`) and the visitor home shows two call buttons (audio / video, "১ মিনিট ফ্রি", small "শুধু ১৮+ দের জন্য"). No form, no tick.
- The free minute is the normal daily free minute (60 s per Dhaka day). No billing function was changed. After it is used the page asks to register or log in ("রেজিস্ট্রেশন করে আবার কথা বলুন").
- One free minute per phone per day: `live-sql/76_web_visitor.sql` (browser ID + fingerprint+IP + per-IP cap). Same-day registration on the same phone gets 0 free; next Dhaka day = normal rule.
- Admin switch: Maintenance flag `web.visitor_call` (OFF = login page as before). Failing anything = login page as before.
- Bots/crawlers never create visitors. Facebook in-app browser shows an "open in Chrome" box (mic/camera do not work inside it).
- CompleteRegistration (Pixel) still fires only for a real registration, never for a visitor account.
- Code: `apps/web-app/src/VisitorHome.tsx`, `src/device.ts`, `App.tsx`; one optional `visitor` prop in `packages/native-ui/src/App.tsx` (APKs never pass it).
- Deploy order: GK pastes SQL 76 on LIVE first, then run "Web app live". Rollback: Actions "Web app live" action=rollback; SQL rollback file 76_web_visitor_rollback.sql.
- Load rule (GK): nothing runs on a timer for visitors. No presence ping, no free-offer poll, no online counts. The free-minute state is read once and again after a call ends.
