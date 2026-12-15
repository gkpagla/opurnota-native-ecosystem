# Live e jawar checklist

## Age niyom

Ei checklist source, sandbox ar staging verification-er jonno. Main-e direct push, production DB, security ba takar niyom bodlano jabe na. Protiti kaj alada branch o PR-e review korte hobe.

## ১. Test

- [ ] Root-e `npm ci`, `npm run typecheck`, `npm test` chalate hobe.
- [ ] Admin web-er production build check korte hobe.
- [ ] Synthetic staging account diye Guest o Listener registration, login, logout, profile ar permission check korte hobe.
- [ ] Dui phone-e audio/video session, incoming ring, accept/decline, network fire asha, background o lock-screen test korte hobe.
- [ ] Free time, rate display, wallet/history o payout status shudhu staging-e expected live parity-r sathe milate hobe. Live balance diye test korben na.
- [ ] Booking, message, report/block o notification feature flag on/off obosthay test korte hobe.
- [ ] Download link, checksum, APK signature, version ar update flow test korte hobe. Chhoto phone-e Bangla text o AM/PM dekhte hobe.
- [ ] Admin role access, audit, error/retry ar unauthorized access staging-e check korte hobe.

## ২. GK-er kaj

- [ ] PR diff o CI result review kore merge-er siddhanto nite hobe.
- [ ] Staging je production theke alada seta nishchit korte hobe.
- [ ] Release signing, hosting access o backup readiness nijer secure storage-e verify korte hobe. Secret PR-e diben na.
- [ ] Approved build o version note record korte hobe. Production deploy-er jonno alada onumodon dite hobe.
- [ ] Deploy-er por login, session, notification o download smoke test korte hobe. Kono real taka transaction test korar age alada onumodon lagbe.

## ৩. Rollback

- [ ] Deploy-er age current stable web deployment ID, APK version o OTA runtime/update ID likhe rakhte hobe.
- [ ] Somossa hole notun rollout bondho kore ager stable web deployment restore korte hobe.
- [ ] Compatible OTA hole release workflow-er rollback-previous ba rollback-to-apk use kore test device-e verify korte hobe.
- [ ] Native change OTA diye ferano jabe na. Ager signed APK-r jonno version/signature compatibility check kore approved recovery release dite hobe.
- [ ] Takar hisab ba DB-te somossa dekhle nijer moto data edit korben na. Evidence rekhe owner-er review o alada recovery plan lagbe.
- [ ] Recovery-r por smoke test abar kore folafol record korte hobe.
