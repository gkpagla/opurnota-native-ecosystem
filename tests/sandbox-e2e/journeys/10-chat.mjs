// Journey 10: paid live chat (20261218000000_paid_chat.sql, GK 2026-12-15).
// Knock -> accept -> chat. Guest pays per message, Listener has a daily free count then pays; all to the platform.
// Charge only when saved, retries never charge twice, contact sharing refused (warning, then suspension),
// message-only block vs full block, report, Admin settings / lift with permission + reason + audit.
import assert from 'node:assert/strict';
import { findContactInfo, checkChatMessage, chatMessageCharge, DEFAULT_CHAT_SETTINGS } from '../../../packages/shared-core/src/chat.ts';

const CONTACT_SAMPLES = [
  ['amar number 01712345678', 'number'],
  ['০১৭১২ ৩৪৫ ৬৭৮ e call dio', 'number'],
  ['500 taka', 'number'],
  ['১৫ তারিখে', 'number'],
  ['zero one seven one two three four five six', 'number'],
  ['শূন্য এক সাত এক দুই তিন চার পাঁচ ছয়', 'number'],
  ['mail koro rahim@gmail', 'email'],
  ['rahim (at) yahoo', 'email'],
  ['dekho https://example.org', 'link'],
  ['www.something.net', 'link'],
  ['t.me/rahim', 'link'],
  ['opurnota dot com', 'link'],
  ['WhatsApp e aso', 'app'],
  ['টেলিগ্রামে আসো', 'app'],
  ['ইমো তে আছি?', 'app'],
  ['ami valo achi, tumi kemon?', null],
  ['আমি খুব ইমোশনাল হয়ে গেছিলাম', null],
  ['আমি এক দুই কথা বলি', null],
  ['I am fine. in the morning I walk', null],
  ['ek dui tin, char e jabo', null],
];

export default async function chat(w) {
  const { client, one, rows, as, account, wallet, code, msg, uuid, simulateApprovedFlag } = w;
  const t = w.counter('chat');

  // Rules: app (shared-core) and server agree ---------------------------------------------------------
  for (const [text, kind] of CONTACT_SAMPLES) {
    assert.equal(findContactInfo(text), kind, `app: ${text}`);
    assert.equal((await one('SELECT chat_private.contact_kind($1) k', [text])).k, kind, `server: ${text}`);
  }
  for (const text of ['', '   ', 'ek', 'a '.repeat(120), 'a '.repeat(121)]) {
    assert.equal((await one('SELECT chat_private.word_count($1) n', [text])).n, checkChatMessage(text).words, `words: ${text.length}`);
  }
  t.check(`app and server refuse the same things in ${CONTACT_SAMPLES.length} samples (any English/Bangla digit, spelled-out numbers, e-mail, links, apps) and count words the same`);

  const settings = await one('SELECT * FROM chat.settings');
  assert.deepEqual([settings.guest_price_paisa, settings.listener_price_paisa, settings.listener_free_per_day, settings.max_words, settings.suspension_days, settings.warn_first],
    [DEFAULT_CHAT_SETTINGS.guestPricePaisa, DEFAULT_CHAT_SETTINGS.listenerPricePaisa, DEFAULT_CHAT_SETTINGS.listenerFreePerDay, DEFAULT_CHAT_SETTINGS.maxWords, DEFAULT_CHAT_SETTINGS.suspensionDays, DEFAULT_CHAT_SETTINGS.warnFirst]);
  const flag = await one("SELECT enabled, locked_off FROM growth.feature_flags WHERE key='chat.paid_messages'");
  assert.equal(flag.enabled, false);
  t.check('defaults: Guest ৳1, Listener ৳1 after 10 free a day, 120 words, 7-day suspension, warning first; flag chat.paid_messages OFF');

  const guest = await account('a', { balance: 500 });
  const poorGuest = await account('a', { balance: 50 });
  const listener = await account('b', { online: true, balance: 300 });
  const stranger = await account('b');
  const owner = await account('admin', { nickname: 'Synthetic chat owner' });
  const support = await account('admin', { nickname: 'Synthetic chat support' });
  for (const [id, role] of [[owner, 'owner'], [support, 'support']]) {
    await client.query('INSERT INTO admin_core.staff_roles(user_id, roles, updated_by) VALUES ($1, ARRAY[$2], $1) ON CONFLICT (user_id) DO UPDATE SET roles = EXCLUDED.roles', [id, role]);
  }

  await as(guest, (c) => assert.rejects(() => c.query('SELECT public.chat_knock($1)', [listener]), msg('feature_off:chat.paid_messages')));
  t.check('with the flag OFF nobody can use chat');
  await simulateApprovedFlag('chat.paid_messages', true);

  // Test clock for the Dhaka day reset.
  await client.query(`CREATE OR REPLACE FUNCTION chat_private.now() RETURNS timestamptz LANGUAGE sql VOLATILE SET search_path TO '' AS
    $$ SELECT coalesce(nullif(current_setting('e2e.chat_now', true), '')::timestamptz, clock_timestamp()) $$`);
  const setNow = (iso) => client.query("SELECT set_config('e2e.chat_now', $1, false)", [iso]);
  await setNow('2026-12-20T10:00:00+06:00');

  try {
    // Knock / accept ----------------------------------------------------------------------------------
    await as(poorGuest, (c) => assert.rejects(() => c.query('SELECT public.chat_knock($1)', [listener]), msg('chat_low_balance')));
    await as(guest, (c) => assert.rejects(() => c.query('SELECT public.chat_knock($1)', [guest]), msg('chat_user_not_found')));
    const contacts = (await as(guest, (c) => c.query('SELECT * FROM public.chat_contacts()'))).rows;
    assert.ok(contacts.some((r) => r.user_id === listener));
    const conv = (await as(guest, (c) => c.query('SELECT public.chat_knock($1) id', [listener]))).rows[0].id;
    assert.equal((await as(guest, (c) => c.query('SELECT public.chat_knock($1) id', [listener]))).rows[0].id, conv);
    await as(guest, (c) => assert.rejects(() => c.query('SELECT public.chat_respond($1,true)', [conv]), msg('chat_not_requested')));
    await as(guest, (c) => assert.rejects(() => c.query("SELECT public.chat_send($1,$2,'hello')", [conv, uuid()]), msg('chat_not_active')));
    const req = (await as(listener, (c) => c.query('SELECT * FROM public.chat_my_conversations()'))).rows;
    assert.equal(req.length, 1); assert.equal(req[0].status, 'requested'); assert.equal(req[0].requested_by_me, false);
    assert.equal((await as(listener, (c) => c.query('SELECT public.chat_status() s'))).rows[0].s.requests, 1);
    assert.equal((await as(listener, (c) => c.query('SELECT public.chat_respond($1,true) s', [conv]))).rows[0].s, 'active');
    t.check('Guest with no money cannot knock; Guest sees online Listener, knocks (twice = same chat); only the Listener can accept; no message before accept');

    // Guest pays every message, once ------------------------------------------------------------------
    const ledger = async (source) => rows('SELECT user_id, kind, paisa FROM public.cash_ledger WHERE source=$1 ORDER BY kind', [source]);
    const send = (who, id, body, conversation = conv) => as(who, (c) => c.query('SELECT public.chat_send($1,$2,$3) r', [conversation, id, body])).then((r) => r.rows[0].r);
    const m1 = uuid();
    const r1 = await send(guest, m1, 'Assalamu alaikum, kemon achen?');
    assert.equal(r1.ok, true); assert.equal(r1.chargedPaisa, 100); assert.equal(r1.balancePaisa, 400);
    const again = await send(guest, m1, 'Assalamu alaikum, kemon achen?');
    assert.equal(again.duplicate, true); assert.equal(again.chargedPaisa, 100);
    assert.equal(await wallet(guest), 400);
    assert.deepEqual(await ledger(m1), [{ user_id: guest, kind: 'charge', paisa: '-100' }, { user_id: null, kind: 'platform', paisa: '100' }]);
    await as(listener, (c) => assert.rejects(() => c.query("SELECT public.chat_send($1,$2,'x')", [conv, m1]), msg('chat_client_id_taken')));
    t.check('Guest message costs ৳1 (charge -100 paisa + platform +100 paisa, same source); a retry with the same id returns the first result and never charges twice');

    // Validation never charges ------------------------------------------------------------------------
    await as(guest, (c) => assert.rejects(() => c.query("SELECT public.chat_send($1,$2,'   ')", [conv, uuid()]), msg('chat_empty')));
    await as(guest, (c) => assert.rejects(() => c.query('SELECT public.chat_send($1,$2,$3)', [conv, uuid(), 'a '.repeat(121)]), msg('chat_too_long')));
    assert.equal((await send(guest, uuid(), 'shobdo '.repeat(120))).ok, true);
    assert.equal(await wallet(guest), 300);
    t.check('empty and 121-word messages are refused with no charge; exactly 120 words is fine');

    // Listener: 10 free a day, then ৳1; resets at Dhaka midnight -------------------------------------
    const words = ['ek', 'dui', 'tin', 'char', 'pach', 'choy', 'saat', 'aat', 'noy', 'dosh'];
    for (let i = 0; i < 10; i += 1) {
      const r = await send(listener, uuid(), `uttor ${words[i]}`);
      assert.equal(r.chargedPaisa, 0); assert.equal(r.free, true); assert.equal(r.freeLeft, 9 - i);
      assert.deepEqual(chatMessageCharge('b', i), { free: true, paisa: 0, freeLeftAfter: 9 - i });
    }
    const paid = uuid();
    const r11 = await send(listener, paid, 'egarotomo');
    assert.equal(r11.free, false); assert.equal(r11.chargedPaisa, 100); assert.equal(await wallet(listener), 200);
    assert.deepEqual(await ledger(paid), [{ user_id: listener, kind: 'charge', paisa: '-100' }, { user_id: null, kind: 'platform', paisa: '100' }]);
    await setNow('2026-12-20T23:59:00+06:00');
    assert.equal((await send(listener, uuid(), 'raat')).chargedPaisa, 100);
    await setNow('2026-12-21T00:00:30+06:00');
    const fresh = await send(listener, uuid(), 'notun din');
    assert.equal(fresh.free, true); assert.equal(fresh.freeLeft, 9);
    t.check('Listener: first 10 messages of the Dhaka day free, 11th costs ৳1, free count resets at 12:00 AM Dhaka');

    // Low balance: answer, no message, no money -------------------------------------------------------
    await client.query("SELECT support_private.cash_post($1,'adjustment',-$2::bigint,$3,'synthetic e2e drain')", [guest, await wallet(guest), uuid()]);
    const before = Number((await one('SELECT count(*) FROM chat.messages')).count);
    const low = await send(guest, uuid(), 'taka nai');
    assert.equal(low.ok, false); assert.equal(low.error, 'low_balance'); assert.equal(low.needPaisa, 100);
    assert.equal(Number((await one('SELECT count(*) FROM chat.messages')).count), before);
    await w.fund(guest, 1_000);
    t.check('Guest with less than ৳1 gets "low_balance": message not saved, nothing charged');

    // Row security / realtime ---------------------------------------------------------------------------
    const seen = (await as(listener, (c) => c.query('SELECT count(*)::int n FROM chat.messages WHERE conversation_id=$1', [conv]))).rows[0].n;
    assert.ok(seen >= 14);
    assert.equal((await as(stranger, (c) => c.query('SELECT count(*)::int n FROM chat.messages'))).rows[0].n, 0);
    assert.equal((await as(stranger, (c) => c.query('SELECT count(*)::int n FROM chat.conversations'))).rows[0].n, 0);
    await as(stranger, (c) => assert.rejects(() => c.query('SELECT * FROM public.chat_messages($1)', [conv]), msg('chat_not_found')));
    await as(guest, (c) => assert.rejects(() => c.query("INSERT INTO chat.messages(id,conversation_id,sender_id,body) VALUES ($1,$2,$3,'free')", [uuid(), conv, guest]), code('42501')));
    await as(guest, (c) => assert.rejects(() => c.query('SELECT * FROM chat.charges'), code('42501')));
    t.check('only the two people can read the chat (realtime row security); nobody can write messages or read charges directly');

    // Contact sharing: warning, then suspension; Admin lifts ---------------------------------------------
    const w1 = await send(guest, uuid(), 'amar number 01712345678');
    assert.equal(w1.ok, false); assert.equal(w1.error, 'contact_warning'); assert.equal(w1.kind, 'number');
    const s1 = await send(guest, uuid(), 'mail dao: abc@gmail.com');
    assert.equal(s1.ok, false); assert.equal(s1.error, 'contact_suspended');
    assert.equal(await wallet(guest), 1_000);
    await as(guest, (c) => assert.rejects(() => c.query("SELECT public.chat_send($1,$2,'hi')", [conv, uuid()]), msg('chat_suspended')));
    await as(guest, (c) => assert.rejects(() => c.query('SELECT public.chat_knock($1)', [stranger]), msg('chat_suspended')));
    const status = (await as(guest, (c) => c.query('SELECT public.chat_status() s'))).rows[0].s;
    assert.ok(status.suspendedUntil); assert.equal(status.warnings, 2);
    const until = new Date(status.suspendedUntil).getTime();
    assert.equal(Math.round((until - Date.parse('2026-12-21T00:00:30+06:00')) / 86_400_000), 7);
    t.check('first number/contact share = warning, second = 7-day chat suspension; both refused and free of charge; suspended person cannot send or knock');

    await as(support, (c) => assert.rejects(() => c.query("SELECT public.admin_chat_lift_suspension($1,'support tries')", [guest]), code('42501')));
    await as(owner, (c) => assert.rejects(() => c.query("SELECT public.admin_chat_lift_suspension($1,' ')", [guest]), msg('Reason required')));
    const lifted = (await as(owner, (c) => c.query("SELECT public.admin_chat_lift_suspension($1,'e2e first time, talked to guest') n", [guest]))).rows[0].n;
    assert.equal(lifted, 1);
    assert.equal((await send(guest, uuid(), 'dukkhito, ar hobe na')).ok, true);
    assert.ok((await w.auditEntries("action='chat.lift_suspension'")).length >= 1);
    const viol = (await as(support, (c) => c.query('SELECT * FROM public.admin_chat_violations(10)'))).rows;
    assert.ok(viol.some((v) => v.user_id === guest && v.outcome === 'suspended'));
    t.check('Admin (users.manage, reason, audit) lifts the suspension; support can see violations but cannot lift');

    // Message-only block vs full block ----------------------------------------------------------------
    await as(listener, (c) => c.query('SELECT public.chat_set_message_block($1,true)', [guest]));
    await as(guest, (c) => assert.rejects(() => c.query("SELECT public.chat_send($1,$2,'hi')", [conv, uuid()]), msg('chat_blocked')));
    await as(guest, (c) => assert.rejects(() => c.query('SELECT public.chat_knock($1)', [listener]), msg('chat_blocked')));
    assert.equal((await as(guest, (c) => c.query('SELECT public.safety_can_interact($1) ok', [listener]))).rows[0].ok, true);
    assert.equal((await as(listener, (c) => c.query('SELECT * FROM public.chat_my_conversations()'))).rows[0].message_blocked_by_me, true);
    assert.equal((await as(guest, (c) => c.query('SELECT count(*)::int n FROM public.chat_my_conversations()'))).rows[0].n, 0);
    const other = await account('a', { balance: 500 });
    assert.equal((await as(other, (c) => c.query('SELECT count(*)::int n FROM public.chat_contacts() WHERE user_id=$1', [listener]))).rows[0].n, 1);
    await as(listener, (c) => c.query('SELECT public.chat_set_message_block($1,true)', [other]));
    assert.equal((await as(other, (c) => c.query('SELECT count(*)::int n FROM public.chat_contacts() WHERE user_id=$1', [listener]))).rows[0].n, 0);
    await as(listener, (c) => c.query('SELECT public.chat_set_message_block($1,false)', [guest]));
    assert.equal((await send(guest, uuid(), 'abar')).ok, true);
    t.check('chat block: blocked Guest cannot message or knock, does not see the chat or the Listener online; calls/booking stay open (safety_can_interact true); unblock restores chat');

    // Report ------------------------------------------------------------------------------------------
    const target = (await one('SELECT id FROM chat.messages WHERE sender_id=$1 ORDER BY created_at LIMIT 1', [listener])).id;
    const rid = (await as(guest, (c) => c.query("SELECT public.chat_report($1,$2,'harassment','kharap kotha') id", [conv, target]))).rows[0].id;
    await as(guest, (c) => assert.rejects(() => c.query("SELECT public.chat_report($1,$2,'harassment',null)", [conv, target]), code('23505')));
    await as(guest, (c) => assert.rejects(() => c.query("SELECT public.chat_report($1,$2,'harassment',null)", [conv, m1]), msg('chat_message_not_found')));
    const queue = (await as(support, (c) => c.query("SELECT * FROM public.admin_chat_reports('open')"))).rows;
    assert.ok(queue.some((r) => r.id === rid && r.message_body === 'uttor ek'));
    await as(support, (c) => assert.rejects(() => c.query("SELECT public.admin_chat_review_report($1,'dismissed','support tries')", [rid]), code('42501')));
    await as(owner, (c) => c.query("SELECT public.admin_chat_review_report($1,'actioned','e2e warned the listener')", [rid]));
    assert.equal((await one('SELECT status FROM chat.reports WHERE id=$1', [rid])).status, 'actioned');
    t.check('report a message (snapshot kept, once a day, only the other person\'s message); Admin queue + review with reason and audit');

    // Admin settings ------------------------------------------------------------------------------------
    await as(support, (c) => assert.rejects(() => c.query("SELECT public.admin_chat_set_settings(200,NULL,NULL,NULL,NULL,NULL,'support tries')"), code('42501')));
    await as(owner, (c) => c.query("SELECT public.admin_chat_set_settings(200,150,3,NULL,NULL,NULL,'e2e price test')"));
    assert.equal((await as(listener, (c) => c.query('SELECT public.chat_status() s'))).rows[0].s.freeLeft, 2);
    assert.equal((await send(guest, uuid(), 'dam barlo')).chargedPaisa, 200);
    assert.ok((await w.auditEntries("action='chat.settings'")).length >= 1);
    await as(owner, (c) => c.query("SELECT public.admin_chat_set_settings(100,100,10,NULL,NULL,NULL,'e2e restore defaults')"));
    const summary = (await as(support, (c) => c.query('SELECT public.admin_chat_summary() s'))).rows[0].s;
    assert.ok(summary.activeChats >= 1);
    t.check('Admin price / free-count change (rates.manage, reason, audit) applies at once; support cannot change it');

    // Full block hides the chat; close / re-knock ----------------------------------------------------------
    await as(guest, (c) => c.query('SELECT public.chat_close($1)', [conv]));
    await as(guest, (c) => assert.rejects(() => c.query("SELECT public.chat_send($1,$2,'x')", [conv, uuid()]), msg('chat_not_active')));
    await as(listener, (c) => c.query('SELECT public.chat_knock($1)', [guest]));
    await as(guest, (c) => c.query('SELECT public.chat_respond($1,true)', [conv]));
    await as(guest, (c) => c.query('SELECT public.safety_block_user($1)', [listener]));
    assert.equal((await send(guest, uuid(), 'call block kintu chat chalu')).ok, true);
    await as(guest, (c) => c.query('SELECT public.safety_unblock_user($1)', [listener]));
    t.check('closed chat refuses messages; Listener can knock a past Guest again; the call block does not block chat (one block never blocks all)');

    const charged = Number((await one("SELECT coalesce(sum(paisa),0) s FROM chat.charges")).s);
    const platform = Number((await one("SELECT coalesce(sum(l.paisa),0) s FROM public.cash_ledger l JOIN chat.charges c ON c.message_id=l.source WHERE l.kind='platform'")).s);
    assert.equal(platform, charged);
    t.check('every chat taka is in the platform ledger, matching chat.charges');
  } finally {
    await client.query("SELECT set_config('e2e.chat_now', '', false)");
    await client.query(`CREATE OR REPLACE FUNCTION chat_private.now() RETURNS timestamptz LANGUAGE sql VOLATILE SET search_path TO '' AS $$ SELECT clock_timestamp() $$`);
    await client.query("UPDATE growth.feature_flags SET enabled=false WHERE key='chat.paid_messages'");
  }
  return t.count;
}
