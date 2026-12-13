# Opurnota V3 — Live web-er sathe kivabe add hobe (Integration Plan)

Tarikh: 2026-12-14 · Base: "Business Strategy & Service Architecture V3", GK-er "Short Full Plan" + "Platform Main Rules", repo `gkpagla/opurnota-native-ecosystem` (main branch), ar Step 1 live rules audit (`docs/native/01-live-rules-audit.md`, PR 2).

Ei file shudhu plan. Kono code, database ba live system change kora hoyni, kono PR khola hoyni.

---

## 0. Ek nojore (summary)

- **Main niyom:** Live web, live database, live taka-r hisab (instant call billing, wallet, payout, bonus, rate) **ekdom jemon ache temon thakbe**. V3-er shob kichu hobe **notun table, notun function, notun screen** diye, ar shob kichu **feature flag diye OFF** obosthay shuru hobe.
- **V3-ke 4 bhage bhag kora hobe**, jhuki onujayi:
  1. **Shudhu lekha/dekhano (kom jhuki):** "Call" theke "Session" terminology, brand/About text, fee dekhano-r notun design, safety reminder.
  2. **Notun data, taka chhoy na (majhari jhuki):** 13ta service category, listener category select, policy/consent, achievement badge, training/profile task (reward chhara).
  3. **Notun taka-r system (beshi jhuki):** Opportunity Centre-er cash reward, referral reward, marketing budget, reward ledger.
  4. **Legal/compliance (owner + lawyer):** BTRC clarification, trade licence, VAT, Terms/Privacy.
- **Order:** Bhag 1 ar 2 age (web + native duitatei), Bhag 3 shudhu sandbox-e test, tarpor legal review + GK-er OK pele production-e flag ON.
- **Already ja hoye ache (repo-te):** Codex "V3 batch 1" — `packages/shared-core`-e V3 helper (`defaultFeatures`, `sessionCategories`, `serviceCopy`, `taskTypes`, `marketingReward`, `validateTask`, `nextTaskStatus`) ar `apps/v3-preview` (local preview, real data nei). "Web batch 2" — live web-e notice board, About ar Safety page deploy hoyeche. Ei plan oigulo-ke base hisebe dhore, ar ja missing seta bole.

---

## 1. Live-ke surokkhito rakhar niyom (protita step-e manbo)

1. **Live table-e column add/change/delete kora hobe na.** `calls`, `cash_wallets`, `cash_ledger`, `cash_rates`, `profiles`, `presence` ityadi-te hat deya hobe na. Notun data lagle **notun table** (e.g. `session_meta`, `listener_categories`), jeta live row-er id refer kore.
2. **Live function (`cash_start_call`, `cash_close`, `cash_post`, `admin_adjust_cash`, `admin_review_cash` ityadi) edit hobe na.** Notun kaj lagle **notun naam-er function** (e.g. `growth_*`, `v3_*`).
3. **Live table-e notun trigger bosano hobe na.** Referral/qualifying activity check hobe **scheduled job** diye (Supabase cron / Edge Function), ja live table **shudhu read** korbe.
4. **Shob notun feature default OFF.** Server-side flag table theke ON/OFF. Flag OFF thakle notun function kaj korbe na (server-e check, shudhu UI-te na).
5. **Sandbox age.** Shob notun migration age disposable sandbox Supabase-e, synthetic account diye. Production data diye test kora jabe na.
6. **Parity test pass thakte hobe.** `tests/current-live-parity`-er 104 check protita notun migration-er pore-o pass korte hobe. Expected financial result kokhono bodlano jabe na.
7. **Production migration = GK-er alada OK, protita batch-e.** "Ager bar OK diyechilen" dhore neya hobe na.
8. **Shob taka paisa (integer) te.** Onno kono unit nei. Percent hobe basis points (2000 = 20%), jate rounding bhul na hoy.
9. **Example rate (৳5 / ৳2.50) production default na.** UI shob somoy live `cash_rates` theke rate dekhabe.
10. **Protita kaj = alada branch + PR**, AGENTS.md onujayi. `AI-Handoff-Checkpoint.md`-e short entry.

---

## 2. V3-er protita bhag: kothay ki change hobe

Chinho: **W** = live web (user site), **N** = native app (Guest/Listener), **A** = Admin panel, **DB** = Supabase (additive).

### 2.1 Brand Identity (V3 section 01)

| Kaj | Kothay | Kivabe |
|---|---|---|
| Brand line "মন খুলে কথা বলার আপন জায়গা" | W, N, A | Shared copy file theke (nicher 2.2 dekhun). |
| About Us text, "chikitsa/therapy/dating/joun-seba na" disclaimer | W (About page already ache, text update), N (About screen), APK download page | Shudhu text. Live web-e deploy-er age GK-er OK. |
| Business category "Human Connection, Friendly Conversation & Emotional Wellbeing" | Play/APK listing, website meta, footer | Shudhu text. "Mental health treatment" type keyword use hobe na. |

Jhuki: kom. Live logic chhoy na.

### 2.2 Terminology "Call" theke "Session" (V3 section 02)

**Main kotha: shudhu user je lekha dekhen seta bodlabe. Database column, function naam, API, log — kichui bodlabe na.** `calls` table `calls`-i thakbe, `cash_start_call` `cash_start_call`-i thakbe.

Kivabe korbo:

1. **Ekta shared copy dictionary** (`packages/shared-core`-e, already `serviceCopy` ache, seta baraite hobe) — key: `session.start`, `session.end`, `session.incoming`, `status.available` ityadi; value: Bangla + English. V3-er 20ta wording-er shobgula ekhane.
2. **Native app** shuru thekei notun wording use korbe (kono purono user nei, tai bhangar bhoy nei).
3. **Live web**: `references/current-web/user` ar `admin`-e ekhon hard-coded lekha ache (e.g. "ভয়েস কল", "ভিডিও কল", "কল চার্জ", "কল আয়", "টাকা উত্তোলন", "কল শেষ হয়েছে।" — ~8ta file-e "কল" ache). Egulo **ekta text map file-e** nie asha hobe, tarpor ek PR-e wording bodlano. Shudhu text change, logic same. GK-er OK niye deploy.
4. **Status mapping (shudhu label):**
   - `presence.is_online = true` → "Available"
   - `is_online = false` → "Unavailable"
   - `is_busy = true` → "In Session"
   - Notun **Break** status (plan-e ache) → "Break" — eta notun data, tai additive table `listener_status_ext` (listener_id, status, until) dorkar. Break mane live dispatch-e listener-ke offer jabe na — eta kivabe hobe seta Decision D3 te.
5. **Je jaygay "call" thakbe (V3 nijei bolche):** Android permission rationale (microphone/camera), Privacy Policy-te technical description, Terms-e legal disclosure, Agora/VoIP technical doc. Ekhane "audio/video communication" accurate thakbe, "session" diye lukano jabe na.
6. **Push notification text:** web push (`/api/push`) ar native FCM, duitar text-e "Incoming Session". Push sender server-er text change = live change, tai web wording PR-er sathe eksathe.
7. **Admin panel:** Admin-e duita-i dekhano jabe (e.g. "Session (call)") jate admin purono log-er sathe milate paren.
8. **Rollout:** Flag `ui.session_terminology`. Native-e ON thekei shuru. Web-e text map ready hole flag diye switch, problem hole sathe sathe purono text-e ferot.

Jhuki: kom. Kintu ekta jinish: "Commission" → "Platform Service Share", "Withdrawal" → "Earnings Withdrawal" — shudhu naam; withdrawal-er niyom (min ৳100, 10/20/30 tarikh, bKash/Nagad/Rocket) same thakbe.

### 2.3 Service Categories — 13ta (V3 section 03)

Repo-te ekhon `sessionCategories`-e **matro 5ta** ache (friendly-talk, daily-stories, expat-life, hobbies, language-practice). V3-e 13ta. Prothom kaj: shared-core list 13ta-te update, stable `slug` + Bangla/English naam.

| Kaj | Kothay | Kivabe |
|---|---|---|
| Category master list | DB: notun `service_categories` (slug, name_bn, name_en, sort, active) | Admin ON/OFF korte parbe. Hard-code na, karon pore barano/komano lagbe. |
| Listener nijer category select | N (Listener app profile), W (listener profile page), DB: `listener_categories` (listener_id, category_slug) | Additive. `profiles` table chhoy na. |
| Guest category choose kore session | N, W | **Phase 1:** Guest category select kore → listener list filter hoy (je listener oi category niyeche) + session-e category tag thake (`session_meta` table, call_id ke refer kore). Incoming screen-e listener dekhen "Topic: প্রবাসের গল্প". **Live dispatch (`cash_start_call`) bodlabe na** — ekhon-o broadcast shob online listener-ke jabe. |
| Category-aware dispatch (shudhu oi category-r listener-ke offer) | DB: notun function | **Phase 2, Decision D2.** Eta live instant call flow-er pashe notun function hobe, purono-ta thakbe. |
| "Scheduled Friendly Session" | Booking module | Eta asole booking (plan step 7). Booking ready na hole ei category UI-te lukano thakbe. |

Rate: **ekhon shob category-r rate same** (live `cash_rates` audio/video). Category-wise alada rate chaile seta live rate structure change — Decision D4.

### 2.4 Fee dekhano (V3 section 04)

| Kaj | Kothay | Kivabe |
|---|---|---|
| Guest card: "প্রতি মিনিট সেশন ফি — ৳X", "১০ মিনিটের আনুমানিক খরচ — ৳Y", "বর্তমান ব্যালেন্স — ৳Z" | W, N | X = live `cash_rates.customer_paisa` (audio/video alada). Y = X × 10. Z = live wallet. **Shudhu read + gun**, kono notun hisab na. |
| Listener card: "প্রতি মিনিট সেশন আয় — ৳X", "১০ মিনিটের সম্ভাব্য আয়" | W, N | X = live `cash_rates.listener_paisa`. "Shombhabbo" shobdo thakbe, karon live-e listener per-second pay. |
| Daily free 60 second | W, N | Live-e ache — card-e chhoto line: "আজকের ফ্রি সময় বাকি: ৬০ সেকেন্ড" (live `daily_free_usage` read). Rule same. |
| Low-balance warning | W, N | Live-e call nijei thame, agey warning nei. Notun shudhu UI warning (balance < 10 minute-er khoroch hole). Rule same. |
| Example math table (৳5/৳2.50, 50/50 share) | Kothao live default na | Admin "Rate preview" tool-e dekhano jabe: admin rate dile ei table auto toiri hobe. |

Jhuki: kom. Shudhu UI. Ekta kotha: V3-er "Platform gross share 50%" — eta live rate-er upor depend kore, auto bodlabe na.

### 2.5 Opportunity Centre (V3 section 05–07) — shobcheye boro ar jhukipurno

Eta notun taka-r system. Tai **3 dhape** ON hobe:

**Dhap A — Reward chhara (cash OFF):** Listener dashboard-e "আজকের সুযোগ" card, Personal Growth task (profile completion, safety quiz, privacy training, audio check, availability publish), badge. Kono taka nei. Flag: `growth.opportunity_centre`.

**Dhap B — Non-referral cash task (limited budget):** Creative content, training reward. Prepaid marketing budget theke. Manual review. Flag: `growth.paid_rewards` + budget > 0.

**Dhap C — Referral/Guest Growth cash reward:** Verified referral, qualifying activity, contribution formula (20% cap). Flag: `growth.referrals`. Legal review + fraud check ready hole.

#### Database (shob notun, alada schema `growth`-e jate live table-er sathe mishe na)

| Table | Ki rakhbe |
|---|---|
| `growth.feature_flags` | key, enabled, audience (a/b/admin), updated_by, updated_at (asole eta shob V3-er common flag table, 3 nombor section dekhun) |
| `growth.campaigns` | campaign id, naam, type, start/end, status ON/OFF, monthly budget limit |
| `growth.tasks` | task id, campaign, type (V3-er A–E), title, instructions, reward_paisa (fixed, range na — Decision D6), deadline, max participants, proof type, verification type (auto/manual), disclosure required |
| `growth.task_participations` | listener, task, status (available→started→submitted→under_review→approved/rejected→credited), **unique (task, listener)** jate double claim na hoy |
| `growth.submissions` | proof (link/file path), submitted_at, reviewer, rejection reason, appeal text, appeal status |
| `growth.referral_codes` | listener-er unique code/link |
| `growth.referral_attributions` | notun user, referrer, code, registered_at, **unique (referred_user)** — ek user ek bar-i attribute hobe |
| `growth.qualifying_events` | scheduled job live `cash_ledger`/`calls` read kore likhe: "referred guest prothom paid session korechen", "repeat session" |
| `growth.budgets` | mash-wise budget, reserved, spent |
| `growth.budget_reservations` | task accept holei reward amount reserve (V3: "accepted valid task-er payment reserve thakbe") |
| `growth.reward_ledger` | protita reward: amount_paisa, status (pending/approved/credited/reversed), reason, **idempotency key unique** |
| `growth.content_consents` | creator-er usage consent (V3 section D) |
| `growth.achievement_levels`, `growth.listener_levels` | Starter…Ambassador, kokhon kar level bodlalo |
| `growth.audit_log` | admin-er protita action (append-only, update/delete RLS diye bondho) |

#### Function (shob `SECURITY DEFINER`, RLS on)

- `growth_start_task`, `growth_submit_proof`, `growth_review_submission` (admin), `growth_appeal`, `growth_credit_reward` (admin/finance role), `growth_reverse_reward`.
- Protita function check korbe: flag ON kina, user blocked/suspended kina (live `closed_accounts`/`is_blocked` **read**), budget ache kina, duplicate kina. Shob ek transaction-e, `FOR UPDATE` lock diye (concurrent claim bondho).
- Budget shesh → notun task auto pause, kintu reserved payment thake.

#### Reward kivabe listener-er wallet-e jabe? (Decision D1 — **GK approved 2026-12-14**)

**GK-er sidhanto:** Reward alada taka/paisa **reward balance**-e thakbe. Verification ar hold time shesh hole **ekbar-i** main wallet-e transfer hobe. Reward amount, hold time ar eligibility Admin set korben. Tai design: `growth.reward_ledger` (pending → held → released / reversed), per-reward idempotency key, release-er shomoy ekta notun function live `cash_post` diye ekbar credit kore (reward id = source, tai double credit hoy na). Hold-er moddhe fraud/refund dhora porle reversal reward balance-ei hobe, wallet chhoy na.

Nicher option duita chhilo GK-er decision-er age:

Live wallet `cash_wallets` + `cash_ledger` (type-e `bonus` already ache). Duita upay:

- **Option 1 (recommend):** Reward prothome shudhu `growth.reward_ledger`-e thakbe. Listener Opportunity Centre-e "অনুমোদিত আয় ৳৪৫" dekhben. Admin finance protidin/saptahik batch approve korle **ekta notun function** live `cash_post`-ke `bonus` type diye call korbe (reason + reward id note-e). Ete live wallet-er niyom (balance negative hoy na, withdrawal niyom) same thake, ar protita taka-r source trace kora jay. **Kintu eta live wallet-e lekha, tai GK-er spesific OK lagbe.**
- **Option 2:** Reward kokhono live wallet-e jabe na, alada payout (manual bKash). Live puro achhuto, kintu listener-er duita balance — confusion, admin-er kaj beshi.

#### Marketing profit protection (V3 section 07)

- Formula already shared-core-e ache (`marketingReward`, basis points, cap). Server-e same formula SQL function hisebe, ar dutor result test diye milano.
- **"Direct Service Expenses" ki — seta GK-ke define korte hobe** (Agora khoroch per minute? SMS? payment gateway fee?) — Decision D5. Define na hole 0 dhorle reward beshi hoye jabe, tai default hobe admin-set fixed per-minute expense.
- Daily free 60 second-er listener earning platform-er share theke jay — eta "Listener Earnings"-e dhorte hobe.
- Refund/reversal: referred guest-er pore refund hole reward reverse (`growth_reverse_reward`), listener-er reward balance theke kata; already wallet-e chole gele **due** (booking-er due system-er sathe eksathe, step 8).
- Reward period: contribution kotodin dhore gona hobe (e.g. prothom 30 din) — Decision D5.

#### Fraud protection (V3 section 12 + amar jog kora)

- Live-e **duplicate account check nei** (ek phone = ek account, ar kichu na). Referral reward ON korar age: device fingerprint/install id (native app theke), same phone/NID/payout number check, self-referral bondho (referrer ar referred-er payout number same hole block).
- Shudhu screenshot diye taka na — V3 nijei bolche. Proof hobe server data: registration, real paid session (`cash_ledger` charge), referral code.
- Listener nijer refer kora guest-er sathe session kore reward nite parbe kina — **Decision D7** (collusion jhuki: listener nije fake guest baniye nije-i talk kore).
- Ek listener mash-e max koto reward — cap.

#### Guest-der jonno niyom

- Guest Satisfaction task-e "duration-only bonus" thakbe na (shared-core `validateTask` already bondho kore). Guest-ke session lomba korte chap deya nishiddho — Listener Agreement-e lekha.
- Guest-ke kokhono jante deya hobe na listener reward pachchen kina? Na — V3 bole paid relationship disclose. External post-e "#sponsored/বিজ্ঞাপন" lagbe.

### 2.6 Task Verification Engine (V3 section 06)

- Status flow already shared-core `nextTaskStatus`-e ache. Ekta gap: V3-e **appeal** ache; ekhon `rejected → under-review` ache, seta-i appeal. Admin-e appeal queue alada dekhano.
- Repo-r helper "pure UI" — server-e same transition SQL-e enforce korte hobe (client-er upor bhorsha na).
- Auto verification: referral registration, completed session, profile completion, quiz score — server data diye auto. Content/video/poster — manual review.

### 2.7 Listener Achievement System (V3 section 08)

- Live-e already **monthly listener bonus** ache (`admin_cash_bonus_round`, `cash_bonus_tiers`). **Seta same thakbe**, Achievement level alada jinish.
- Level = badge + special task access. "Performance bonus" jodi taka hoy, seta Opportunity Centre-er reward ledger diye jabe, live bonus tier-er sathe double na hoy — Decision D8 (level bonus ar live monthly bonus duita-i thakbe kina).
- Level calculate hobe scheduled job diye (rating, punctuality, complaint, session count — live data read). Rating ar complaint system native plan-e notun (live-e rating nei) — tai Silver/Gold level rating system ready hole.

### 2.8 Admin "Growth & Marketing" section (V3 section 09)

Notun admin panel (`apps/admin-web`, plan step 4) -e alada menu. Live admin panel (`references/current-web/admin`) chhoyna. 20ta item:

- **Dhap A-te:** Task Creator, Campaign Manager, Campaign ON/OFF, Content Approval, Proof Review, Task Completion Analytics.
- **Dhap B-te:** Marketing Budget, Monthly Budget Limit, Reward Rate Settings, Task Payment Ledger, Reward Reversal History.
- **Dhap C-te:** Guest/Listener Acquisition, Referral Verification, Fraud Review, Ambassador Management, Campaign Profit Report, CAC, Returning Guest Report, Marketing ROI.
- Permission (RBAC): "Growth Editor" (task banano), "Growth Reviewer" (proof approve), "Finance" (reward credit) — alada. Live-e ekta-i admin role ache; RBAC notun table diye (plan step 4). Live `is_admin()` (MFA shoho) base thakbe.

### 2.9 Community & Sexual Content Policy (V3 section 10)

| Kaj | Kothay | Kivabe |
|---|---|---|
| Policy text (শালীনতা ও নিরাপদ ব্যবহারের নীতিমালা) | W (Safety page already ache — text add), N, APK page, footer | Text. |
| Terms, Privacy, Refund, Community Guidelines, Listener Agreement page | W, N | Live-e Terms/Privacy/Refund page **nei** (audit). Notun page. Lawyer review-er age "Draft" chhapano jabe na live-e — Decision D9. |
| Consent record (version shoho) | DB: `policy_versions`, `policy_consents` (user, doc, version, accepted_at) | Additive. Registration-e notun user tick dibe. **Purono user**: next login-e ekbar consent screen — kintu ete login-e ekta notun step ashe; flag diye ON (`policy.consent_gate`). |
| 18+ ghoshona | Registration + consent screen | Live-e nei. Notun user-er jonno checkbox; purono user consent screen-e. |
| Session screen reminder | W call panel, N session screen | Shudhu text line. |
| Report screen-e category (sexual, harassment, blackmail...) | W, N, DB | Live `reports` table ache — column add na kore, notun `report_details` table (report_id, category) — additive. |

### 2.10 Bangladesh legal (V3 section 11)

Eta code kaj na, kintu **cash reward ar production rollout-er gate**:

- Architecture already V3-er moto: shudhu app-er bhitore registered user-der moddhe communication (Agora/WebRTC), kono phone number dialing, PSTN termination, international routing, number/airtime bikri nei. Native app-eo eta thakbe — **kono "phone e call koro" feature add hobe na.**
- "Session" naam dile licence-er baire chole jay na — V3 nijei bolche. Tai BTRC written clarification + BD lawyer review **Dhap C (referral cash) ar APK public release-er age**.
- Marketing text-e "therapy", "mental illness treatment", "guaranteed recovery", "guaranteed income" thakbe na. Opportunity Centre-e "নিশ্চিত আয়" lekha nishiddho — copy review checklist-e.
- Trade licence, VAT/tax, digital commerce guideline, data privacy — GK-er kaj (owner-only).

---

## 3. Feature flag design (V3 + native plan-er common)

Ekta-i server-side flag table, live web, native app, admin — shobai pore. Shuru-te shob OFF (terminology native-e ON).

| Flag | Ki ON kore | Default |
|---|---|---|
| `ui.session_terminology` | Web-e notun wording | OFF web, ON native |
| `catalog.categories` | Category select/filter/tag | OFF |
| `catalog.category_dispatch` | Category-aware dispatch (Phase 2) | OFF |
| `policy.consent_gate` | Login-e consent screen | OFF |
| `growth.opportunity_centre` | Opportunity Centre card, non-cash task, badge | OFF |
| `growth.paid_rewards` | Cash reward task | OFF |
| `growth.referrals` | Referral code + reward | OFF |
| `growth.achievements` | Level system | OFF |
| `app.maintenance` | Maintenance mode (plan-e ache) | OFF |

- Flag change shudhu admin (pore RBAC "Super Admin"), protita change `audit_log`-e.
- App/web 1 minute cache kore; server function protita call-e nijei flag check kore (UI bypass kore keu RPC call korleo kaj hobe na).
- Kill switch: jekono problem-e flag OFF = shathe shathe bondho, live call/wallet-e kono asar nei.

---

## 4. GK-er 12 step dev order-er sathe kivabe mishbe

| Step | Native plan | Ei step-e V3-er ki jog hobe |
|---|---|---|
| 1. Live rules audit | PR 2 (done, merge baki) | V3-er jonno extra audit: `cash_ledger` type `bonus` use, free 60s accounting, duplicate-account gap — ei plan-e covered. |
| 2. Shared TS core | `packages/shared-core` | Copy dictionary (20 wording), 13 category, fee display helper (rate × minute), flag key list, task/reward type TS-e (ekhon JS). |
| 3. Auth/profile/security | Login, profile | 18+ ghoshona, policy consent (version), listener category select, bio/hobby. |
| 4. Admin foundation | Admin Next.js, RBAC, audit log | Flag table UI, category manager, policy version manager, Growth role-gulo. |
| 5. Guest app | Guest screen | Session wording, category choose + filter, fee card, safety reminder, report category. |
| 6. Listener app | Listener screen | Available/Unavailable/In Session/Break, category, earnings card, **Opportunity Centre Dhap A** (non-cash). |
| 7. Booking | Booking Slots v1 (niche 4.1 dekhun), branch `native/booking-slots-v1` | "Scheduled Friendly Session" category ON. |
| 8. Wallet/payout | KYC, due, payout | Reward ledger → wallet transfer (Decision D1), reversal → due. **Opportunity Centre Dhap B** sandbox-e. |
| 9. Agora native | Native calling | Session screen reminder, incoming "Topic" dekhano. |
| 10. Sandbox testing | Full test | Growth fraud test (double claim, duplicate referral, concurrent claim, budget shesh, refund reversal), parity 104 check. |
| 11. APK beta | Beta | Flags: terminology ON, categories ON, Opportunity Centre Dhap A ON. Cash OFF. |
| 12. Production rollout | Prod | Live web wording PR deploy (GK OK), tarpor Dhap B, legal clearance-er por Dhap C. |

**Live web-er jonno alada chhoto track** (native-er sathe parallel, protita alada PR + GK OK):
- W1: Text map + Session wording + fee card + low-balance warning (shudhu UI).
- W2: Safety page-e policy text, footer, About update.
- W3: Terms/Privacy/Refund page + consent (lawyer review-er por).
- W4: Category select (listener) + category filter/tag (guest) — `catalog.categories` flag.
- W5: Opportunity Centre web version (listener-der jara web use koren) — native Dhap A-r sathe.

### 4.1 Step 7: Booking Slots v1 (GK spec, 2026-12-13)

GK-er dewa full spec. Ager platform rule-er sathe mile na emon jaygay **ei notun spec-i cholbe**.

**Branch:** `native/booking-slots-v1` (Step 6-er upor stack). Staging Supabase access approve na hoya porjonto **mock data** diye.

**Listener app**
- Free-time slot toiri/edit/delete: tarikh, shuru, shesh, max duration.
- Mode: shudhu Audio, naki Audio+Video.
- Admin-set taka/paisa rate dekhano.
- Slot status: available, booked, active, completed, cancelled.
- Booking list ar session countdown.

**Guest app**
- Listener-er free slot dekha; filter: tarikh, shomoy, audio/video, rate.
- Kompokkhe 10 minute booking.
- Wallet theke taka reserve/debit.
- Confirmation, countdown, reminder.
- Shesh hobar 2 minute age warning.
- 10 minute extension shudhu porer slot free thakle; onno confirmed booking-er upor kokhono na.

**Session rule**
- Duita booking-er majhe 1 minute buffer.
- Connect howar shomoy booked shomoyer bhitorei gona hobe.
- Listener deri korle: tar karone jotota shomoy gelo, guest totota proportional refund pabe. **(Notun, ager rule-e chhilo na.)**
- Guest deri/no-show/age chole gele: guest-er karone baki shomoyer refund nei.
- Listener 5 minute-e na ele: guest full refund, listener 10% penalty.
- Penalty-r moto balance na thakle due hobe, porer aay theke kete newa hobe.
- Listener-er payment ashol connected second hisebe.
- Shob hisab taka/paisa-y.

**Admin integration**
- Admin-set rate pora.
- Booking cancel/refund/no-show review.
- Slot, session, penalty, refund, due recovery dekha.
- Audit log entry.

**Technical rule**
- Shared-core type ar validation use.
- Production data, live wallet, `finish_call`, top-up logic achhuto.
- Production migration na.
- Shudhu additive native adapter/screen/test.
- Typecheck, unit test, build chalano.
- Branch push, `TASKS/current-task.md` ar `TASKS/next-task.md` update.

**Report format (shesh hole):** commit SHA, changed file list, test result, build result, blocker, notun owner decision reference.

**Khola proshno:** Spec-e `BOOKING-DECISION-001` theke `012` ar `feature/booking-slots-v1` branch-er commit `0c6da26`-er kotha bola ache. Egulo ei repo-te (opurnota-native-ecosystem) nei: oi branch, commit, ar `TASKS/` folder kono-tai pawa jayni. GK confirm korechen egulo ei repo-te nei, pore janaben. Totokkhon shudhu ei spec-er lekha diye kaj cholbe.

---

## 5. Test plan

- **Parity:** protita additive migration-er por `tests/current-live-parity` (104 check) — kono expected value bodlano jabe na.
- **Growth unit test:** shared-core already 22 line test ache; barano: 13 category, copy key missing check, fee display rounding (paisa).
- **Growth DB test (sandbox Postgres):** double claim, same referral dui bar, same user dui referrer, concurrent credit (2 parallel transaction), budget 0 hole notun task bondho kintu reserved thake, blocked user task korte pare na, refund → reversal, flag OFF hole RPC reject.
- **Copy test:** UI-te "therapy", "guaranteed" shobdo na thakar check (CI-te grep).
- **Real device:** Android-e session screen, push text, permission text.

---

## 6. Jhuki (risk) ar ki korbo

| Jhuki | Ki korbo |
|---|---|
| Web wording change-e live UI bhenge jawa | Shudhu text map, logic na; staging-e dekhe deploy; flag diye ferot. |
| Reward system-e taka hariye jawa (double credit, fraud) | Unique constraint, idempotency key, transaction lock, budget cap, manual approval prothom 2–3 mash. |
| Duplicate/fake account diye referral | Device id, payout number, NID check; referral ON shudhu KYC-wala listener-er jonno. |
| Listener-guest collusion | Decision D7; same device/number hole block; Fraud Review queue. |
| Category dispatch-e call kom connect hoy | Phase 1-e dispatch bodlabe na; Phase 2 alada function, ON korar age data dekhe. |
| Legal (BTRC, consumer law) | Dhap C ar public APK-er age written clarification; marketing copy checklist. |
| Purono user-der consent screen-e confusion | Shorto ar shohoj screen, ekbar-i; flag diye dhire dhire. |
| AI tool-gulo (AI Studio, Codex) live file-e hat deya | AGENTS.md rule; `references/current-web` shudhu alada owner-approved PR-e. |
| Shared-core-e V3 helper ar native core alada hoye jawa | Ek jaygay (shared-core) rakha, TS-e convert step 2-e. |

---

## 7. GK-er sidhanto lagbe (Decision list)

| # | Proshno | Amar recommendation |
|---|---|---|
| D1 | Approved reward listener-er **live wallet-e** jabe (notun function diye `bonus` hisebe), naki alada payout? | Live wallet-e, admin batch approve-er por — trace kora shohoj. Kintu eta live wallet-e lekha, tai alada OK. |
| D2 | Guest category choose korle shudhu oi category-r listener-ke offer jabe (dispatch change), naki ekhon-er moto shobai-ke, shudhu topic dekhabe? | Prothome shobai-ke + topic tag. Pore data dekhe Phase 2. |
| D3 | Listener "Break"-e thakle live dispatch kivabe offer bondho korbe? Live function bodlano chhara upay: Break = presence offline kore deya (listener app nije). | Break = app presence ping bondho rakhe (live rule-e listener offline hoye jay) + Break status alada dekhay. Live function achhuto. |
| D4 | Category-wise alada rate lagbe? | Na, ekhon shob category same live rate. |
| D5 | Profit formula-e "Direct Service Expenses" ki ki, ar referred guest-er koto din-er usage gona hobe? | Admin-set per-minute expense (Agora + gateway), 30 din window. |
| D6 | Reward range (৳10–30) — fixed amount per task, naki admin range-er moddhe nijer moto? | Protita task-e admin fixed amount set kore, range shudhu guideline. |
| D7 | Listener nijer refer kora guest-er sathe session korle reward pabe? | Na (collusion jhuki). Referred guest onno listener-er sathe session korle qualify. |
| D8 | Achievement "performance bonus" ar live monthly bonus duita-i thakbe? | Live bonus same; level-e shudhu badge + task access, taka na (prothom phase-e). |
| D9 | Terms/Privacy/Refund lawyer review-er age live web-e dibo? | Na, review-er por. Ager porjonto About/Safety-te disclaimer. |
| D10 | Purono user-der consent screen kokhon theke? | W3 deploy-er 1 saptah por, notice board-e age janiye. |
| D11 | Referral cash reward kader jonno? | Shudhu KYC-verified listener. |

Ager audit-er 7ta decision (KYC kobe theke, manual adjustment reason, 20% guard, specific listener call, purono table cleanup, OTP, booking-er 6 proshno) ekhon-o baki — egulo V3-er Dhap B/C-er sathe jora (bishesh kore KYC ar due).

---

## 8. Porer kaj (GK OK dile)

1. D1–D11 decision.
2. Step 2-e shared-core update (13 category, copy dictionary, flag key) — chhoto PR, live chhoy na.
3. Web track W1 (text map + Session wording) — PR, staging check, GK OK niye deploy.
4. Sandbox-e `growth` schema migration + DB test.
