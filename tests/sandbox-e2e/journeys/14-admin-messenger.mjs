// Journey 14: Opurnota Admin app server side (live-sql/37): who gets push, photo upload/read rules, thread reader,
// and that a push failure never blocks a user message or a deposit. Supabase Storage/Vault/pg_net are stand-ins (run.mjs).
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

export default async function adminMessenger(w) {
  const { client, rows, one, as, account, code } = w;
  const t = w.counter('admin-messenger');
  const owner = await account('admin', { nickname: 'AM owner' });
  const chat = await account('admin', { nickname: 'AM chat' });
  const money = await account('admin', { nickname: 'AM money' });
  const none = await account('admin', { nickname: 'AM none' });
  const gone = await account('admin', { nickname: 'AM disabled' });
  const guestA = await account('a', { balance: 5_000 });
  const guestB = await account('a');
  const listener = await account('b');
  await client.query('DELETE FROM admin_core.staff_roles WHERE user_id = ANY($1)', [[owner, chat, money, none, gone]]);
  await client.query("INSERT INTO admin_core.staff_roles(user_id, roles, updated_by) VALUES ($1, ARRAY['owner'], $1) ON CONFLICT (user_id) DO UPDATE SET roles = ARRAY['owner']", [owner]);
  await as(owner, (c) => c.query("SELECT public.admin_set_staff_access($1, ARRAY['support.manage'], 'am chat')", [chat]));
  await as(owner, (c) => c.query("SELECT public.admin_set_staff_access($1, ARRAY['payouts.read','payouts.manage'], 'am money')", [money]));
  await as(owner, (c) => c.query("SELECT public.admin_set_staff_access($1, ARRAY['support.manage','payouts.read'], 'am gone')", [gone]));
  await as(owner, (c) => c.query("SELECT public.admin_set_staff_disabled($1, true, 'am gone')", [gone]));

  // phones
  const tokens = {};
  const session = {};
  for (const [name, id] of Object.entries({ owner, chat, money, none, gone })) {
    session[name] = crypto.randomUUID();
    tokens[name] = `${name}-token-${'x'.repeat(30)}`;
    await client.query('INSERT INTO auth.sessions(id, user_id) VALUES ($1, $2)', [session[name], id]);
  }
  const asSession = async (id, sid, fn) => {
    await client.query("SELECT set_config('request.jwt.claims',$1,false)", [JSON.stringify({ sub: id, role: 'authenticated', aal: 'aal2', session_id: sid })]);
    await client.query('SET ROLE authenticated');
    try { return await fn(client); } finally { await client.query('RESET ROLE'); }
  };
  const ids = { owner, chat, money, none, gone };
  for (const name of ['owner', 'chat', 'money', 'none']) {
    await asSession(ids[name], session[name], (c) => c.query('SELECT public.admin_app_push_register($1)', [tokens[name]]));
  }
  // the disabled admin's phone registered before being disabled
  await client.query('INSERT INTO admin_push.devices(token, user_id, session_id) VALUES ($1,$2,$3)', [tokens.gone, gone, session.gone]);
  await client.query('INSERT INTO auth.sessions(id, user_id) VALUES ($1, $2)', [crypto.randomUUID(), guestA]);
  const gs = (await one('SELECT id FROM auth.sessions WHERE user_id=$1', [guestA])).id;
  await asSession(guestA, gs, (c) => assert.rejects(() => c.query('SELECT public.admin_app_push_register($1)', ['guest-token-' + 'x'.repeat(30)]), code('42501')));
  t.check('only a signed-in admin can register a phone for admin push (a Guest cannot)');

  const logged = async (since) => rows('SELECT body FROM net.log WHERE id > $1 ORDER BY id', [since]);
  const mark = async () => Number((await one('SELECT coalesce(max(id),0) m FROM net.log')).m);
  const toks = (entry) => entry.body.tokens.slice().sort();

  // new user message -> only admins with support.manage (owner, chat); not money-only, no-access, or disabled
  let m = await mark();
  await as(guestA, (c) => c.query("SELECT public.send_support_message($1,'hello admin','message')", [guestA]));
  let sent = await logged(m);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].body.type, 'admin_support');
  assert.equal(sent[0].body.conversation_id, guestA);
  assert.deepEqual(toks(sent[0]), [tokens.chat, tokens.owner].sort());
  assert.ok(!JSON.stringify(sent[0].body).includes('hello admin'), 'message text must not be sent through push');
  t.check('new user message pushes to Owner and chat admin only, without the text');

  // an admin reply does not push admins
  m = await mark();
  await as(chat, (c) => c.query("SELECT public.send_support_message($1,'hi there','message')", [guestA]));
  assert.equal((await logged(m)).length, 0);
  t.check('an admin reply sends no admin push');

  // deposit request -> payouts.read admins (owner, money); chat admin not
  m = await mark();
  await client.query("INSERT INTO public.cash_requests(id,user_id,kind,paisa,status,created_at) VALUES ($1,$2,'deposit',50000,'pending',now())", [crypto.randomUUID(), guestA]);
  sent = await logged(m);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].body.type, 'admin_cash');
  assert.deepEqual(toks(sent[0]), [tokens.money, tokens.owner].sort());
  t.check('new deposit request pushes to Owner and money admin only');

  // app payout request -> same
  m = await mark();
  const account_id = crypto.randomUUID();
  await client.query("INSERT INTO payout.accounts(id,listener_id,method,account_name,account_number) VALUES ($1,$2,'bkash','Test Person','01712345678')", [account_id, listener]);
  await client.query("INSERT INTO payout.requests(id,listener_id,account_id,method,account_name,account_number,paisa,due_on) VALUES ($1,$2,$3,'bkash','Test Person','01712345678',20000,current_date)", [crypto.randomUUID(), listener, account_id]);
  sent = await logged(m);
  assert.equal(sent.length, 1);
  assert.deepEqual(toks(sent[0]), [tokens.money, tokens.owner].sort());
  t.check('new app payout request pushes to Owner and money admin only');

  // push token list: more than 5 admin phones are all included
  for (let i = 0; i < 7; i++) {
    const sid = crypto.randomUUID();
    await client.query('INSERT INTO auth.sessions(id, user_id) VALUES ($1,$2)', [sid, owner]);
    await client.query('INSERT INTO admin_push.devices(token, user_id, session_id) VALUES ($1,$2,$3)', [`extra-${i}-${'y'.repeat(30)}`, owner, sid]);
  }
  m = await mark();
  await as(guestB, (c) => c.query("SELECT public.send_support_message($1,'hello again','message')", [guestB]));
  sent = await logged(m);
  assert.equal(sent[0].body.tokens.length, 2 + 7 + 1 - 1 + 0, 'owner 8 phones + chat 1 = 9');
  t.check('every admin phone is in the push list (not only the first 5)');

  // push failure never blocks the message or the deposit
  await client.query("DELETE FROM vault.secrets WHERE name = 'opurnota_native_push_url'");
  await as(guestA, (c) => c.query("SELECT public.send_support_message($1,'no secret','message')", [guestA]));
  await client.query("INSERT INTO vault.secrets VALUES ('opurnota_native_push_url','https://push.example.test')");
  await client.query("CREATE OR REPLACE FUNCTION net.http_post(url text, body jsonb, headers jsonb, timeout_milliseconds integer) RETURNS bigint LANGUAGE plpgsql AS $f$ BEGIN RAISE EXCEPTION 'push down'; END $f$");
  await as(guestA, (c) => c.query("SELECT public.send_support_message($1,'push down','message')", [guestA]));
  await client.query("INSERT INTO public.cash_requests(id,user_id,kind,paisa,status,created_at) VALUES ($1,$2,'deposit',60000,'pending',now())", [crypto.randomUUID(), guestA]);
  await client.query("CREATE OR REPLACE FUNCTION net.http_post(url text, body jsonb, headers jsonb, timeout_milliseconds integer) RETURNS bigint LANGUAGE sql AS $f$ INSERT INTO net.log(body) VALUES (body) RETURNING id $f$");
  assert.ok((await one("SELECT count(*) n FROM public.support_messages WHERE user_id=$1 AND body IN ('no secret','push down')", [guestA])).n >= 2);
  t.check('a missing secret or a failing push service never blocks a message or a deposit request');

  // thread reader
  const thread = await as(chat, (c) => c.query('SELECT public.admin_app_thread($1, NULL) t', [guestA]).then((r) => r.rows[0].t));
  assert.ok(thread.some((x) => x.side === 'admin' && x.admin_name === 'AM chat'));
  assert.ok(thread.some((x) => x.side === 'user'));
  for (const who of [money, none, gone]) await as(who, (c) => assert.rejects(() => c.query('SELECT public.admin_app_thread($1, NULL)', [guestA]), code('42501')));
  await as(guestB, (c) => assert.rejects(() => c.query('SELECT public.admin_app_thread($1, NULL)', [guestA]), code('42501')));
  t.check('thread reader shows who answered; money-only, no-access, disabled admins and other users are refused');

  // photos: upload rules
  const up = (id, name) => as(id, (c) => c.query("INSERT INTO storage.objects(bucket_id, name) VALUES ('support-photos', $1)", [name]));
  await up(guestA, `${guestA}/one.jpg`);
  await assert.rejects(() => up(guestB, `${guestA}/two.jpg`), code('42501'));
  await assert.rejects(() => up(money, `${guestA}/two.jpg`), code('42501'));
  await assert.rejects(() => up(none, `${guestA}/two.jpg`), code('42501'));
  await up(chat, `${guestA}/by-admin.jpg`);
  t.check('a user uploads only to their own folder; only a support admin uploads to a user folder');

  for (let i = 0; i < 20; i++) await up(guestB, `${guestB}/f${i}.jpg`);
  await assert.rejects(() => up(guestB, `${guestB}/f-over.jpg`), code('42501'));
  t.check('a user is limited to 20 uploads per hour');

  const blocked = await account('a');
  await client.query("INSERT INTO public.support_threads(user_id, nickname, blocked) VALUES ($1, 'blocked', true) ON CONFLICT (user_id) DO UPDATE SET blocked = true", [blocked]);
  await assert.rejects(() => up(blocked, `${blocked}/x.jpg`), code('42501'));
  t.check('a blocked user cannot upload');

  // photos: read rules
  const count = (id, name) => as(id, (c) => c.query('SELECT count(*)::int n FROM storage.objects WHERE name = $1', [name]).then((r) => r.rows[0].n));
  // The stand-in objects table has the real RLS switched on but the live read policy is applied by 37 on the same table.
  assert.equal(await count(guestA, `${guestA}/one.jpg`), 1);
  assert.equal(await count(guestB, `${guestA}/one.jpg`), 0);
  assert.equal(await count(chat, `${guestA}/one.jpg`), 1);
  assert.equal(await count(money, `${guestA}/one.jpg`), 0);
  assert.equal(await count(gone, `${guestA}/one.jpg`), 0);
  t.check('a photo is readable by its user and support admins only');

  // send_support_photo
  await as(guestA, (c) => c.query('SELECT public.send_support_photo($1,$2)', [guestA, `${guestA}/one.jpg`]));
  const photo = await one('SELECT sender_id, attachment_path FROM public.support_messages WHERE user_id=$1 AND attachment_path=$2', [guestA, `${guestA}/one.jpg`]);
  assert.equal(photo.sender_id, guestA);
  await as(chat, (c) => c.query('SELECT public.send_support_photo($1,$2)', [guestA, `${guestA}/by-admin.jpg`]));
  await as(guestA, (c) => assert.rejects(() => c.query('SELECT public.send_support_photo($1,$2)', [guestA, `${guestB}/f1.jpg`]), /Invalid photo/));
  await as(guestA, (c) => assert.rejects(() => c.query('SELECT public.send_support_photo($1,$2)', [guestA, `${guestA}/missing.jpg`]), /Invalid photo/));
  await as(guestB, (c) => assert.rejects(() => c.query('SELECT public.send_support_photo($1,$2)', [guestA, `${guestA}/one.jpg`]), code('42501')));
  await as(money, (c) => assert.rejects(() => c.query('SELECT public.send_support_photo($1,$2)', [guestA, `${guestA}/one.jpg`]), code('42501')));
  await as(guestB, (c) => assert.rejects(() => c.query('SELECT public.send_support_photo($1,$2)', [guestB, `${guestB}/missing.jpg`]), /Invalid photo/));
  t.check('photo messages: own or support-admin only, object must exist in that user folder');

  await client.query("INSERT INTO storage.objects(bucket_id, name, owner) VALUES ('support-photos', $1, $2)", [`${blocked}/y.jpg`, blocked]);
  await as(blocked, (c) => assert.rejects(() => c.query('SELECT public.send_support_photo($1,$2)', [blocked, `${blocked}/y.jpg`]), code('42501')));
  t.check('a blocked user cannot send a photo message');

  // Guest/Listener paths and money are untouched by all of this
  assert.equal(await w.wallet(guestA), 5_000);
  t.check('wallets are unchanged by chat, photos and push');

  return t.count;
}
