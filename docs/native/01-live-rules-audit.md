# ধাপ ১: Live rules audit (2026-12-13)

উদ্দেশ্য: GK-এর "Platform-er Main Rules" আর "Short Full Plan" এখনকার live web আর database-এর সাথে মিলিয়ে দেখা। কী আগে থেকেই live আছে, কী নতুন বানাতে হবে, আর কোথায় নতুন rule live rule-এর সাথে মেলে না, সেটা এখানে লেখা।

প্রমাণ কোথা থেকে: `references/current-web/` (live web source), `tests/current-live-parity/production-schema-reference.sql` (2026-12-12-এর read-only schema export) আর সেই schema-র 104-check test। Production database-এ কোনো query চালানো হয়নি, কিছু বদলানোও হয়নি। Schema export এক দিনের পুরনো, তাই production-এ কাজ শুরুর আগে আবার মিলিয়ে নিতে হবে।

চিহ্ন: ✅ live আছে, মিলে যায় · 🟡 আংশিক আছে · ❌ নেই, নতুন (additive) বানাতে হবে · ⚠️ নতুন rule live rule-এর সাথে মেলে না, GK-এর সিদ্ধান্ত লাগবে

## ১. Instant call billing (live, বদলানো যাবে না)

| বিষয় | Live-এ কীভাবে চলে | GK-এর rule | অবস্থা |
|---|---|---|---|
| Guest charge | `support_private.cash_close`: পেইড সেকেন্ড থেকে শুরু হওয়া প্রতি মিনিটে `customer_paisa` (`ceil(paid/60) × rate`) | Started-minute billing | ✅ |
| Listener আয় | সংযুক্ত প্রতি সেকেন্ডে (ফ্রি + পেইড) `listener_paisa/60`, প্রতি কলে একবার round | Actual connected second | ✅ |
| Waiting/ring সময় | `media_at`-এর আগে কোনো চার্জ বা আয় নেই | Waiting-এর payment নেই | ✅ |
| সংযোগ বিচ্ছিন্ন | দুই পক্ষের শেষ heartbeat থেকে 15 সেকেন্ড পর বন্ধ, শেষ সময় ধরা হয় শেষ heartbeat + 3 সেকেন্ড | Disconnected সময়ের payment নেই | ✅ |
| ব্যালেন্স শেষ | `stop_at` = ফ্রি সময় + ব্যালেন্সে যত মিনিট হয়; তখন কল নিজে থেকে শেষ | Low-balance warning | 🟡 কল থামে, কিন্তু আগে কোনো warning দেখায় না। App-এ শুধু UI warning যোগ হবে, rule একই থাকবে |
| দৈনিক ফ্রি সময় | Guest প্রতিদিন (ঢাকা সময়) 60 সেকেন্ড ফ্রি। আংশিক ব্যবহার করলেও সেদিনের পুরো 60 সেকেন্ড শেষ ধরা হয়। ফ্রি সময়ের listener আয় platform-এর অংশ থেকে যায় | Rule-এ উল্লেখ নেই | ✅ যেমন আছে তেমন থাকবে |
| Guest early end | ব্যবহার করা started-minute পর্যন্তই চার্জ | "Guest early end করলে refund নেই" (booking-এর জন্য) | ✅ instant call-এ কোনো refund ধারণাই নেই |
| Rate | `cash_rates` (audio/video): `customer_paisa`, `listener_paisa`; admin বদলায় `admin_set_cash_rate`, `admin_set_listener_rate`; পরিবর্তন `cash_rate_history`-তে লেখা থাকে | Admin manually rate set করবে | ✅ |
| Rate guard | Customer rate ≥ listener rate, এর বেশি কোনো guard নেই | (আগের অনুরোধ) 20% profit protection | ⚠️ নতুন rule। Live rate-এ guard বসাতে হলে GK-এর আলাদা OK লাগবে |
| কল কে পায় | `cash_start_call` সব অনলাইন, ফ্রি, ঠিক mode-এর, reachable listener-কে offer পাঠায়; প্রথম যে গ্রহণ করে (reservation token দিয়ে) সে পায় | Guest listener profile দেখে বেছে নেবে | ⚠️ Live-এ guest নির্দিষ্ট listener বেছে নিতে পারে না, এটা broadcast। নির্দিষ্ট listener-কে কল করা নতুন ফিচার (additive RPC), instant-call rule বদলাবে না |
| মাসিক listener bonus | `admin_cash_bonus_round` আর tier টেবিল | Plan-এ নেই | ✅ যেমন আছে থাকবে |

## ২. Wallet ও payout

| বিষয় | Live | GK-এর rule | অবস্থা |
|---|---|---|---|
| টাকা | `cash_wallets.balance_paisa`, `cash_ledger` (deposit, charge, earning, adjustment, withdrawal, refund, bonus), সব paisa | সব taka/paisa | ✅ |
| Coin | পুরনো coin টেবিল আর function DB-তে এখনো আছে (`wallets`, `transactions`, `coin_packages`, `topup_requests`, `payout_requests`, `calls.total_coins`, `finish_call`, `request_call`, `approve_topup` ইত্যাদি)। Live web এগুলো ব্যবহার করে না। Coin থেকে টাকায় রূপান্তর `legacy_cash_conversion`-এ লেখা আছে | Coin system পুরো বাদ | 🟡 Native app কোনো coin জিনিস ব্যবহার করবে না। DB থেকে মুছে ফেলা আলাদা কাজ, GK-এর OK লাগবে (live data) |
| টাকা যোগ (Guest) | `cash_request` deposit, তারপর অ্যাডমিন চ্যাটে পেমেন্ট, অ্যাডমিন `admin_review_cash` দিয়ে approve | Wallet top-up | ✅ |
| উত্তোলন (Listener) | কমপক্ষে ৳100, সর্বোচ্চ ৳10,00,000; bKash/Nagad/Rocket; টাকা সাথে সাথে আটকে রাখা হয়; পরিশোধের দিন মাসের 10, 20, 30 (`next_payout_day`) | bKash/Nagad/bank payout | 🟡 Bank নেই। Bank যোগ করা নতুন method, additive |
| KYC | কিছুই নেই। এখনকার listener KYC ছাড়াই উত্তোলন করতে পারেন | KYC ছাড়া payout নয় | ⚠️ এখনই চালু করলে live listener-দের উত্তোলন আটকে যাবে। নতুন listener-দের জন্য, নাকি সবার জন্য একটা তারিখ থেকে, GK ঠিক করবেন |
| Manual adjustment | `admin_adjust_cash`: শুধু Guest-কে জমা, কারণ ঐচ্ছিক (না দিলে "অ্যাডমিনের সরাসরি জমা"), admin id note-এ লেখা হয় | Reason ও audit log বাধ্যতামূলক | ⚠️ Live-এ কারণ ঐচ্ছিক। নতুন admin panel-এ কারণ বাধ্যতামূলক করা যায় (শুধু UI), DB rule বদলাতে GK-এর OK লাগবে |
| Due / negative balance | `cash_post` ব্যালেন্স কখনো 0-এর নিচে যেতে দেয় না | Listener-এর due, future earning থেকে recover | ❌ আলাদা due ledger লাগবে (additive)। Live wallet rule একই থাকবে |

## ৩. Account, auth ও নিরাপত্তা

| বিষয় | Live | GK-এর rule | অবস্থা |
|---|---|---|---|
| Role | `profiles.role` a (Guest), b (Listener), admin। Role বদলানো শুধু admin পারে (trigger) | আলাদা role | ✅ |
| Login | BD ফোন `01XXXXXXXXX` + 6 ডিজিট পিন, internal email `<phone>@kothabolar.app`, password = SHA-256। Web-এ passkey (experimental) আছে | Passkey/OTP/biometric | 🟡 Native-এ passkey/biometric নতুন বানাতে হবে। OTP-র জন্য SMS provider লাগবে (খরচ, GK-এর সিদ্ধান্ত) |
| International নম্বর | নেই, regex শুধু BD | BD ও international | ❌ নতুন identity format লাগবে, পুরনো login যেন না ভাঙে |
| Admin | `is_admin()`: role admin আর MFA (aal2) বাধ্যতামূলক | RBAC, আলাদা finance permission | 🟡 একটাই admin role। RBAC নতুন (additive) |
| Ban/suspend | `closed_accounts` (স্থায়ী বা সাময়িক, কারণসহ log), আর support chat-এ block করলেও account block হয়। Block হলে কল, রিকোয়েস্ট, presence সব বন্ধ | Ban/suspend হলে call, booking, payout বন্ধ | ✅ নতুন booking/payout-এও একই `is_blocked` check লাগাতে হবে |
| 18+ | কোনো check বা ঘোষণা নেই | 18+ only | ❌ |
| Duplicate account | কোনো check নেই (এক নম্বরে এক account ছাড়া) | নিষিদ্ধ | ❌ (KYC/NID দিয়ে ধরা যায়) |
| Terms/Privacy consent | About আর Safety পেজ আছে। Terms, Privacy, Refund policy পেজ নেই, consent রেকর্ড নেই | Consent, terms version | ❌ |
| ফোন নম্বর গোপন | Profile-এর ফোন column অন্যরা দেখতে পায় না | — | ✅ |
| Listener location | Listener চাইলে আনুমানিক লোকেশন (~1 কিমি) শেয়ার করেন, শুধু admin দেখেন, ঐচ্ছিক | — | ✅ Listener app-এ রাখতে হবে |

## ৪. Listener ফিচার

| বিষয় | Live | অবস্থা |
|---|---|---|
| Online/Offline | `presence.is_online`, 25 সেকেন্ড পরপর ping; 75 সেকেন্ড ping না পেলে, বা web push subscription না থাকলে, অফলাইন ধরা হয় | ✅ Native-এ app বন্ধ থাকলেও কল পেতে FCM push লাগবে (web push-এর মতো), এটা নতুন |
| Break | নেই | ❌ |
| Audio / Audio+Video mode | `accepts_audio`, `accepts_video` | ✅ |
| Busy | `is_busy` কলের সময় | ✅ |
| Photo, bio, hobby, category | শুধু `nickname`, `avatar_url` (upload UI নেই) | ❌ |
| Earnings dashboard | Wallet-এ কলের আয়ের ইতিহাস, আয়ের হার | 🟡 |
| Free-time slot, booking | নেই | ❌ |

## ৫. Guest ফিচার

| বিষয় | Live | অবস্থা |
|---|---|---|
| অনলাইন listener তালিকা (audio/video আলাদা, ব্যস্ত/ফ্রি) | `online_listeners_by_media` | ✅ |
| Rate আগে দেখা | কল বাটনে প্রতি মিনিটের দর | ✅ estimated cost দেখানো নতুন UI |
| Listener profile, search/filter | নেই | ❌ |
| Call history, wallet history | `/history` | ✅ |
| Report | `reports` টেবিল আছে, admin-এ রিপোর্ট তালিকা আছে; user দিক থেকে support chat-এ "report" ধরনের মেসেজ | 🟡 |
| Block (নির্দিষ্ট listener-কে) | নেই | ❌ |
| Rating | নেই | ❌ |
| Notice board | `group_announcements` (audience a/b) | ✅ |

## ৬. Booking (পুরোটাই নতুন)

Live-এ booking-এর কিছুই নেই। সব নতুন টেবিল আর function-এ হবে, instant call-এর `cash_*` function ছোঁয়া হবে না। বানানোর আগে GK-কে এগুলো ঠিক করে দিতে হবে:

1. Booking fee কাটার সময় টাকা কোথায় থাকবে: wallet থেকে কেটে আলাদা "held" ledger entry, settle হলে listener-এর আয় আর platform-এর অংশ।
2. Listener actual connected সময়ের জন্য পাবেন, guest পুরো fee দেবেন। বাকিটা platform-এর, এটা ঠিক কিনা।
3. No-show penalty: booking fee-এর 10%, paisa-তে round কীভাবে হবে (নিচে, উপরে, নাকি কাছের সংখ্যায়)।
4. Listener-এর due: due কি wallet-এ আলাদা দেখাবে, আর পরের আয় থেকে কতটা করে কাটা হবে (পুরোটা, নাকি একটা অংশ)।
5. Booking rate: instant call-এর একই `cash_rates`, নাকি আলাদা booking rate।
6. Extension-এর 10 মিনিট: আগে থেকে টাকা কাটা হবে, নাকি started-minute হিসেবে।

## ৭. Admin

| বিষয় | অবস্থা |
|---|---|
| Users, block, suspend, close, verify | ✅ |
| Cash requests, payouts, rates, bonus | ✅ |
| Notice board | ✅ |
| Activity, earnings report, group ledger | ✅ |
| Agora settings | ✅ |
| KYC, booking, refund/penalty review | ❌ |
| Feature flags, maintenance mode, terms version | ❌ (feature flag-এর TypeScript code PR 1-এ আছে, backend নেই) |
| RBAC, পুরো immutable audit log | 🟡 কিছু log আছে (rate history, suspension, payout review, verification, manual credit), সব জায়গায় নয় |

## ৮. Native app-এর জন্য কারিগরি কথা

- কল media: live-এ Agora চালু থাকলে Agora, না থাকলে পুরনো WebRTC (`call_signals` দিয়ে)। Native app প্রথমে শুধু Agora সমর্থন করবে।
- Native app একই `/api/agora` endpoint-এ token চাইবে। Sandbox Supabase দিয়ে পরীক্ষার সময় আলাদা API লাগবে, কারণ production API শুধু production Supabase-এর login চেনে।
- PR 1-এর `native-core` `NativeCallController` live flow-এর সাথে পুরো মেলে না (`cash_start_call` আসলে dispatch id দেয়, call id নয়; `cash_incoming` array দেয়)। ধাপ ২-এ ঠিক করা হবে।

## GK-এর সিদ্ধান্ত লাগবে (⚠️)

1. **KYC ছাড়া payout বন্ধ:** এখনকার listener-দের জন্য কবে থেকে?
2. **Manual adjustment-এ কারণ বাধ্যতামূলক:** শুধু নতুন admin panel-এ, নাকি DB rule-এও?
3. **20% profit guard:** Live rate-এ বসানো হবে কিনা।
4. **নির্দিষ্ট listener-কে সরাসরি কল:** এখন সবাইকে একসাথে যায়। নির্দিষ্ট listener-কে কল করার নতুন অপশন যোগ হবে কিনা (পুরনোটাও থাকবে)।
5. **Coin টেবিল মুছে ফেলা:** এখন নয়, নাকি data backup নিয়ে পরে।
6. **OTP:** কোন SMS provider, খরচ কে দেবে।
7. **Booking-এর ৬টা প্রশ্ন** (উপরে ৬ নম্বর অংশে)।

এসব সিদ্ধান্ত না আসা পর্যন্ত যে ধাপগুলো live rule ছোঁয় না (shared core, auth screen, guest/listener app-এর live ফিচার), সেগুলো এগিয়ে যাবে।
