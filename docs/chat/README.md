# Paid live chat (sandbox / staging)

GK 2026-12-15. Server: `supabase/sandbox/migrations/20261218000000_paid_chat.sql`. Rules: `packages/shared-core/src/chat.ts`
(app checks before sending, server re-checks; e2e journey 10 proves both agree). Flag `chat.paid_messages`, default OFF.

## Niyom
- Guest online Listener ke "Nok" kore (chat onurodh), Listener grohon kore. Listener tar ager Guest (instant session / chat, 90 din) ke nok korte pare. Duijon duijon ke nok korle nijei chalu.
- Guest protiti message ৳1. Listener protidin 10 ta free (Dhaka raat 12 tay reset), tarpor ৳1. Sob taka platform. Admin dam / free sonkha bodlay (`rates.manage`, karon + audit).
- Message save holei taka kate, ek transaction e. Client message id = primary key + ledger source: retry e dui bar kate na. Balance kom = `low_balance`, message jay na.
- Ledger: live `cash_post` diye, purono kind: sender `charge` -paisa, `platform` +paisa, note "চ্যাট মেসেজ". `chat.charges` e protiti message er hishab (finance alada kore dekhte pare). Live table bodlano hoyni.
- 120 shobdo / 1000 okkhor, khali na.
- Guest-Listener chat e kono number na: je kono English/Bangla digit, 5+ shobde lekha number ("zero one seven ..."), email, link, WhatsApp/Telegram/imo ityadi. Prothombar sotorkota (message jay na, onno pokkho dekhe na, taka kate na), porer bar 7 din chat suspension. Admin tule dite pare. Admin support chat e ei niyom nei.
- Chat block (`chat.message_blocks`): je block khayeche se message pathate / nok korte pare na, chat list e blocker ke online o dekhe na. Call/booking er block (`safety.user_blocks`) alada: ek block e sob block hoy na.
- Report: message lomba chap dile ba ⋯ menu theke. Message er copy Admin pay.
- Realtime: `chat.messages`, `chat.conversations` `supabase_realtime` publication e, row security: shudhu duijon pore.

## Admin
`/app-chat`: summary, report review, suspension (dewa / tule dewa), niyom bhonger list, dam o niyom. Sob kaj e karon + `admin_core.audit_log`.

## Baki
- Notun message er push notification (app bondho thakle) ekhono nei.
- Production e jete GK er alada OK.

## Audio / video call block (alada migration `20261218000100_call_block_media.sql`)
Tin alada switch: chat, audio call, video call. `safety.user_blocks` e `audio`/`video` flag (ager sob block = dui-i true). Audio block = random call e audio ring jay na, audio-only slot dekha jay na, audio booking refuse; video cholbe. Je block dilo ar je khelo, dui pokkhe-i. Purono `safety_block_user` = audio+video. App: block korar somoy ar "ব্লক করা তালিকা" e tin chip. `cash_start_call`/`cash_incoming`/booking function text-patch kora (production e GK er alada OK lagbe). e2e journey 11.
