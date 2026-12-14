# Phone test checklist (APK beta, plan step 10-11)

GK nijer haate phone e test korar jonno. Protiti line e tick din (☐ → ☑). Kono line fail korle: screenshot/screen recording + somoy + phone model likhe rakhun, ar sei line er number ta bolun.

Database er niyom (billing, booking, refund, reward, flag, admin permission) CI te automatic test hoy (`tests/sandbox-e2e`, 250+ check). Ei list shudhu sei jinish gulo jeta shudhu asol phone e dekha jay: ring, lock screen, fingerprint, sound, network, battery.

## 0. Prostuti

- ☐ 0.1 APK duto (Guest `app.opurnota.guest`, Listener `app.opurnota.listener`) **sandbox** build kina nishchit korun (production na). App er Settings/About e "sandbox" dekhaben.
- ☐ 0.2 Duita Android phone: ekta Guest, ekta Listener. Shombhob hole ekta Samsung/Xiaomi/Oppo/Vivo (battery killer brand) ar ekta onno brand.
- ☐ 0.3 Duto phone e Android version, model, RAM likhe rakhun.
- ☐ 0.4 Shudhu synthetic/test account. Asol user er phone number ba taka use korben na.
- ☐ 0.5 Sandbox e Admin diye test Guest er wallet e test taka add korun (asol bKash/Nagad na).

## 1. Install ar prothom khola

- ☐ 1.1 Facebook/website link theke APK download → "Install unknown apps" allow → install hoy.
- ☐ 1.2 Prothom kholay splash → login/registration screen, crash nei.
- ☐ 1.3 Permission chaile (mic, camera, notification, Listener e location) bangla te bujha jay keno lagbe. "Deny" dileo app crash kore na, por e Settings e jete bole.
- ☐ 1.4 Light/Dark mode duto te shob lekha porha jay.
- ☐ 1.5 Choto screen (5") ar boro screen (6.7") duto te button kete jay na.

## 2. Registration, login, 18+ consent

- ☐ 2.1 BD number (01XXXXXXXXX) diye Guest registration hoy.
- ☐ 2.2 International number (+44…, +971…) diye registration hoy, number thik moto dekhay.
- ☐ 2.3 Eki number diye dui bar account banano jay na.
- ☐ 2.4 18+ confirm na korle egote dey na. Terms, Privacy, Refund, Community policy porte pare.
- ☐ 2.5 Logout → login abar kaj kore. App bondho kore kholle login thake.
- ☐ 2.6 Listener app e Guest account diye login korle dhukte dey na (ar ulta).

## 3. Fingerprint / app lock

- ☐ 3.1 Profile/Settings e "app lock" chalu korte fingerprint chay; fingerprint dile chalu hoy.
- ☐ 3.2 App bondho kore kholle fingerprint chay. Vul angul → dhukte dey na.
- ☐ 3.3 App background e 30 second er beshi rakhle abar fingerprint chay; 30 second er kom hole chay na.
- ☐ 3.4 Fingerprint na thakle phone er PIN/pattern diye khola jay.
- ☐ 3.5 Phone e kono fingerprint/screen lock set na thakle app lock option disabled ba bujhiye dey, crash nei.
- ☐ 3.6 App lock thakleo **incoming ring** ashle answer kora jay (ring app lock e atke thakbe na).

## 4. Wallet ar top-up

- ☐ 4.1 Guest wallet e balance taka (৳) te dekhay, kothao "coin" lekha nei.
- ☐ 4.2 Top-up request: Bangla digit (৫০০) ar English digit (500) duto-i kaj kore.
- ☐ 4.3 Request pathanor por "pending" dekhay; Admin approve korle balance bare, notification ashe.
- ☐ 4.4 Internet off kore top-up tap korle bujhiye dey, double taka kate na.

## 5. Instant call (audio)

- ☐ 5.1 Listener Online kore. Guest list e Listener ke dekhay, audio rate (৳/minute) call er age dekhay.
- ☐ 5.2 Guest call dile Listener phone ring kore: app khola obosthay.
- ☐ 5.3 Listener app **background** e → ring + full-screen incoming screen ashe.
- ☐ 5.4 Listener phone **lock screen** (screen off) → screen jole, lock screen er upor incoming screen, ringtone baje.
- ☐ 5.5 Listener phone **silent/vibrate** mode → vibrate kore, screen ashe.
- ☐ 5.6 Listener app swipe kore bondho (recent theke remove) → tobuo ring ashe kina likhun (brand onujayi alada hote pare).
- ☐ 5.7 Listener "Decline" korle Guest bujhte pare, Guest er taka kate na.
- ☐ 5.8 Answer → duijon duijon ke shune. Timer dui phone e ek-i.
- ☐ 5.9 Earpiece ↔ speaker switch kaj kore. Phone kaner kache nile screen off hoy (proximity).
- ☐ 5.10 Bluetooth/wired headphone lagale sound sekhane jay.
- ☐ 5.11 Mute kaj kore.
- ☐ 5.12 Call cholar shomoy screen lock/home button → call cholte thake, notification e "call cholche" dekhay, firle abar call screen.
- ☐ 5.13 Call er majhe phone e normal SIM call ashle ki hoy likhun (Opurnota call hold/sesh) — app crash kore na.
- ☐ 5.14 Balance shesh hoar 1 minute age low-balance warning ashe; balance shesh hole call nijei kete jay.
- ☐ 5.15 Call sheshe receipt: koto second, koto taka (shuru hoa minute hishebe). Wallet theke thik toto kate. Listener earning thik second hishebe bare.
- ☐ 5.16 Free daily minute: notun din e prothom call er prothom 60 second free dekhay.

## 6. Video call

- ☐ 6.1 Shudhu Audio mode e thaka Listener video call er list e ashe na.
- ☐ 6.2 Video call: dui dike camera dekhay, front/back switch, camera off kaj kore.
- ☐ 6.3 Video te default speaker on.
- ☐ 6.4 Video call 5 minute: phone beshi gorom hoy kina, battery koto komlo likhun.

## 7. Network ar battery

- ☐ 7.1 WiFi → mobile data switch korle call 10 second er moddhe abar jure jay.
- ☐ 7.2 10-15 second internet off → call reconnect kore ba thik moto sesh hoy; taka shudhu connected shomoyer jonno kate.
- ☐ 7.3 Durbol network (2G/3G ba lift er bhitore) e sound kemon likhun.
- ☐ 7.4 Battery saver ON obosthay Listener ring pay kina.
- ☐ 7.5 App er battery-optimisation guide (Samsung/Xiaomi ityadi) dekhay ar settings e niye jay.
- ☐ 7.6 Raat bhor phone charge e rekhe (Doze) shokal e Listener ring pay kina.

## 8. Listener status, Break, booking slot

- ☐ 8.1 Online/Offline/Break button kaj kore; Break e thakle ring ashe na; Break sesh hole abar ashe.
- ☐ 8.2 Listener audio ba audio+video mode bachai korte pare.
- ☐ 8.3 Free-time slot publish (kom pokkhe 10 minute) — Guest app e dekhay.
- ☐ 8.4 Guest slot book kore: taka shathe shathe kate, Guest nije cancel korte pare na.
- ☐ 8.5 30 minute ar 5 minute age reminder ashe (dui phone e).
- ☐ 8.6 Shuru hoar 2 minute age theke join kora jay.
- ☐ 8.7 Sesh hoar 2 minute age extension option (porer booking na thakle); thakle option ashe na.
- ☐ 8.8 Slot er shomoy sesh hole session nijei kete jay.
- ☐ 8.9 Listener 5 minute er moddhe na ele Guest full refund pay (booking ekhono mock: shudhu screen check korun, asol taka na).

## 9. Profile, safety

- ☐ 9.1 Listener photo, bio, hobby, category set kora jay; Guest dekhte pay.
- ☐ 9.2 Report ar block kaj kore; block korle oi user ar list e/call e ashe na.
- ☐ 9.3 Call er shomoy screen recording/screenshot korle ki hoy likhun (no unauthorized recording niyom).
- ☐ 9.4 Notice board e Admin er notice ashe.

## 10. Admin panel (phone browser / PWA)

- ☐ 10.1 admin sandbox URL phone browser e khule "Add to Home screen" (PWA) hoy.
- ☐ 10.2 MFA chara admin kaj korte dey na.
- ☐ 10.3 Rate change korle Guest app e notun rate dekhay.
- ☐ 10.4 Top-up approve, suspend/unsuspend, maintenance mode on/off kaj kore; maintenance e Guest app message dekhay.
- ☐ 10.5 Audit log e protiti kaj, karon shoho, dekhay.

## Result likhar format

```
Line: 5.4
Phone: Samsung A15, Android 14
Ki holo: screen off obosthay ring ashe ni, notification ashche 20 sec pore
Shomoy: 2026-12-15 21:40 (Dhaka)
Screenshot/video: (attach)
```
