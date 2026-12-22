// Journey 13: admin access control (owner, support-only admin, admin with no access, disabled admin, Guest, Listener).
// Live-only admin RPCs are same-name stand-ins in this sandbox; this proves the permission checks, row policies,
// role-change rule, disable, and rollback, plus that Guest/Listener own-data paths still work.
import assert from 'node:assert/strict';

export default async function adminAccess(w) {
  const { client, rows, one, as, account, code } = w;
  const t = w.counter('admin-access');
  const owner = await account('admin', { nickname: 'AC owner' });
  const chat = await account('admin', { nickname: 'AC chat only' });
  const none = await account('admin', { nickname: 'AC no access' });
  const gone = await account('admin', { nickname: 'AC disabled' });
  const guest = await account('a', { balance: 5_000 });
  const guest2 = await account('a', { balance: 1_000 });
  const listener = await account('b', { online: true });
  await client.query("UPDATE admin_core.staff_roles SET roles=roles WHERE false");
  await client.query("DELETE FROM admin_core.staff_roles WHERE user_id = ANY($1)", [[owner, chat, none, gone]]);
  const perms = (id) => as(id, (c) => c.query('SELECT public.admin_permissions() p').then((r) => r.rows[0].p));

  await client.query("INSERT INTO admin_core.staff_roles(user_id, roles, updated_by) VALUES ($1, ARRAY['owner'], $1)", [owner]);
  assert.ok((await perms(owner)).includes('staff.manage'));
  assert.deepEqual(await perms(none), []);
  t.check('once an Owner exists, an admin with no role or access row has no permissions');

  // new admin from the edge function: seeded with no access (service role only)
  const fresh = await account('admin', { nickname: 'AC fresh' });
  await as(owner, (c) => assert.rejects(() => c.query('SELECT public.admin_staff_seed_noaccess($1,$2)', [fresh, owner]), code('42501')));
  await client.query('SELECT public.admin_staff_seed_noaccess($1,$2)', [fresh, owner]);
  assert.deepEqual(await perms(fresh), []);
  t.check('a new admin starts with no access; only the service role can seed it');

  await as(owner, (c) => c.query("SELECT public.admin_set_staff_access($1,ARRAY['support.manage'],'ac support desk')", [chat]));
  assert.deepEqual(await perms(chat), ['support.manage']);
  await as(chat, (c) => assert.rejects(() => c.query("SELECT public.admin_set_staff_access($1,ARRAY['support.manage'],'x')", [none]), code('42501')));
  await as(owner, (c) => assert.rejects(() => c.query("SELECT public.admin_set_staff_access($1,ARRAY['staff.manage'],'x')", [none]), code('22023')));
  await as(owner, (c) => assert.rejects(() => c.query("SELECT public.admin_set_staff_access($1,ARRAY['support.manage'],'x')", [owner]), code('22023')));
  t.check('Owner ticks access; staff.manage cannot be granted; nobody else can grant; Owner cannot edit self');

  // every guarded admin RPC refuses the support-only admin and the no-access admin, allows the Owner
  const rpcs = ['admin_account_closed','admin_activity_report','admin_adjust_cash','admin_agora_settings','admin_apply_booking_technical_refund','admin_booking_report','admin_cancel_booking','admin_cash_bonus_round','admin_cash_bonus_tiers','admin_cash_requests','admin_cash_set_bonus_tier','admin_cash_summary','admin_cash_summary_range','admin_earnings_summary','admin_group_ledger','admin_group_message','admin_kyc_status','admin_list_users','admin_payout_queue','admin_review_cash','admin_set_account_closed','admin_set_account_suspended','admin_set_cash_rate','admin_set_listener_rate','admin_set_user_blocked','admin_set_user_verified','admin_update_booking_settings','admin_user_activity','admin_user_profile'];
  // On live these RPCs are executable by signed-in users (the sandbox staff-lock revokes them); restore live's grants.
  await client.query(`DO $$ DECLARE r record; BEGIN FOR r IN SELECT oid::regprocedure f FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname = ANY($1) LOOP EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', r.f); END LOOP; END $$`.replace('$1', `ARRAY[${rpcs.map((x) => `'${x}'`).join(',')}]`));
  let locked = 0; let guarded = 0;
  for (const fn of rpcs) {
    const n = (await one("SELECT max(pronargs) n FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname=$1", [fn])).n;
    const call = `SELECT public.${fn}(${Array(Number(n)).fill('NULL').join(',')})`;
    const open = (await one("SELECT bool_or(has_function_privilege('authenticated', oid, 'execute')) o FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname=$1", [fn])).o;
    if (!open) { locked += 1; continue; } // staff-locked in the sandbox (20261217000200): refused before the guard, covered by journey 9
    guarded += 1;
    for (const who of [chat, none]) await as(who, (c) => assert.rejects(() => c.query(call), (e) => e.code === '42501' && /Permission .* required|Admin access required/.test(e.message)));
    // Owner passes the permission check: the call either works or fails later for its own (bad NULL input) reasons.
    await as(owner, async (c) => { try { await c.query(call); } catch (e) { assert.notEqual(e.code, '42501', `${fn} refused the Owner: ${e.message}`); } });
  }
  assert.ok(guarded === rpcs.length, `only ${guarded} guarded RPCs exercised (${locked} locked)`);
  t.check(`${guarded} money/user/rate RPCs: Owner passes; support-only and no-access admins are refused by the server`);

  // support path
  const sup = async (c, fn, uid) => {
    const n = Number((await client.query("SELECT max(pronargs) n FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname=$1", [fn])).rows[0].n);
    const args = n === 1 ? [uid] : fn === 'send_support_message' ? [uid, 'hello', 'message'] : [uid, null];
    return c.query(`SELECT public.${fn}(${args.map((_, i) => `$${i + 1}`).join(',')})`, args.map((a, i) => (i === 0 ? a : a)));
  };
  await as(chat, (c) => sup(c, 'send_support_message', guest));
  await as(none, (c) => assert.rejects(() => sup(c, 'send_support_message', guest), code('42501')));
  await as(guest, (c) => sup(c, 'send_support_message', guest));
  await as(guest, (c) => assert.rejects(() => sup(c, 'send_support_message', guest2), code('42501')));
  await as(guest, (c) => assert.rejects(() => sup(c, 'mark_support_read', guest2), code('42501')));
  t.check('support chat: support admin may write for a user; no-access admin may not; a user only writes for themselves');

  // support-only admin: inbox, reply path, resolve, call, screen share all work; the payment-number message does not
  const supportRpcs = ['admin_support_inbox','admin_support_resolve','admin_call_request','admin_screen_share_request','admin_screen_share_status','admin_screen_share_end','admin_remove_own_support_message'];
  for (const fn of [...supportRpcs, 'admin_send_temporary_payment_message']) {
    const n = Number((await one("SELECT max(pronargs) n FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname=$1", [fn])).n);
    const call = `SELECT public.${fn}(${Array(n).fill('NULL').join(',')})`;
    const allowed = fn !== 'admin_send_temporary_payment_message';
    await as(chat, async (c) => {
      try { await c.query(call); assert.ok(allowed, `${fn} should be refused for a support-only admin`); }
      catch (e) { if (allowed) assert.notEqual(e.code, '42501', `${fn} refused the support-only admin: ${e.message}`); else assert.equal(e.code, '42501'); }
    });
    await as(none, (c) => assert.rejects(() => c.query(call), (e) => e.code === '42501'));
  }
  t.check('support-only admin can use inbox, resolve, call, screen share and remove own message, but not send payment numbers; no-access admin can do none');

  // table reads
  await client.query("INSERT INTO public.support_threads(user_id,nickname) VALUES($1,'t1'),($2,'t2') ON CONFLICT DO NOTHING", [guest, guest2]);
  const count = (id, sql) => as(id, async (c) => Number((await c.query(sql)).rows[0].n));
  assert.ok((await count(chat, 'SELECT count(*) n FROM public.support_threads')) >= 2);
  assert.equal(await count(none, 'SELECT count(*) n FROM public.support_threads'), 0);
  assert.equal(await count(chat, 'SELECT count(*) n FROM public.cash_wallets WHERE user_id <> auth.uid()'), 0);
  assert.equal(await count(none, 'SELECT count(*) n FROM public.cash_wallets WHERE user_id <> auth.uid()'), 0);
  assert.equal(await count(chat, 'SELECT count(*) n FROM public.cash_ledger WHERE user_id <> auth.uid()'), 0);
  assert.equal(await count(chat, 'SELECT count(*) n FROM public.payout_requests'), 0);
  assert.ok((await count(guest, `SELECT count(*) n FROM public.cash_wallets WHERE user_id='${guest}'`)) === 1);
  assert.equal(await count(guest, `SELECT count(*) n FROM public.cash_wallets WHERE user_id<>'${guest}'`), 0);
  await client.query("INSERT INTO admin_core.staff_access(user_id,permissions) VALUES($1,ARRAY['finance.read'])", [none]);
  assert.ok((await count(none, 'SELECT count(*) n FROM public.cash_wallets WHERE user_id <> auth.uid()')) >= 3);
  await client.query('DELETE FROM admin_core.staff_access WHERE user_id=$1', [none]);
  t.check('tables: support admin reads chats but not wallets/ledger/payouts; no-access admin reads nothing; finance read opens wallets; users see only their own');

  // role changes
  await as(guest, (c) => assert.rejects(() => c.query("UPDATE public.profiles SET role='admin' WHERE id=$1", [guest]), code('42501')));
  await as(listener, (c) => assert.rejects(() => c.query("UPDATE public.profiles SET role='admin' WHERE id=$1", [listener]), code('42501')));
  await as(chat, async (c) => assert.equal((await c.query("UPDATE public.profiles SET role='admin' WHERE id=$1", [guest])).rowCount, 0));
  await as(chat, (c) => assert.rejects(() => c.query("UPDATE public.profiles SET role='b' WHERE id=$1", [chat]), code('42501')));
  await as(chat, async (c) => assert.equal((await c.query("UPDATE public.profiles SET nickname='hacked' WHERE id=$1", [guest2])).rowCount, 0));
  await as(none, async (c) => assert.equal((await c.query("UPDATE public.profiles SET nickname='hacked' WHERE id=$1", [guest2])).rowCount, 0));
  await as(guest, async (c) => assert.equal((await c.query("UPDATE public.profiles SET nickname='My name' WHERE id=$1", [guest])).rowCount, 1));
  await as(owner, (c) => c.query("UPDATE public.profiles SET role='b' WHERE id=$1", [guest2]));
  await as(owner, (c) => c.query("UPDATE public.profiles SET role='a' WHERE id=$1", [guest2]));
  assert.equal((await one('SELECT role FROM public.profiles WHERE id=$1', [guest])).role, 'a');
  t.check('role changes: Guest, Listener and access-limited admins cannot promote anyone; only the Owner can; users still edit their own name');

  // disable
  await as(owner, (c) => c.query("SELECT public.admin_set_staff_access($1,ARRAY['support.manage'],'ac gone')", [gone]));
  await client.query("INSERT INTO auth.sessions(id,user_id) VALUES(gen_random_uuid(),$1),(gen_random_uuid(),$1)", [gone]);
  await client.query("INSERT INTO support_private.admin_push_subscriptions(endpoint,admin_id) VALUES('https://fcm.googleapis.com/x',$1)", [gone]);
  assert.deepEqual(await perms(gone), ['support.manage']);
  await as(owner, (c) => c.query("SELECT public.admin_set_staff_disabled($1,true,'ac disable')", [gone]));
  assert.deepEqual(await perms(gone), []);
  await as(gone, async (c) => assert.equal((await c.query('SELECT public.is_admin() a')).rows[0].a, false));
  await as(gone, (c) => assert.rejects(() => sup(c, 'send_support_message', guest), code('42501')));
  assert.equal(Number((await one('SELECT count(*) n FROM auth.sessions WHERE user_id=$1', [gone])).n), 0);
  assert.equal(Number((await one('SELECT count(*) n FROM support_private.admin_push_subscriptions WHERE admin_id=$1', [gone])).n), 0);
  await as(chat, (c) => assert.rejects(() => c.query("SELECT public.admin_set_staff_disabled($1,false,'x')", [gone]), code('42501')));
  await as(owner, (c) => assert.rejects(() => c.query("SELECT public.admin_set_staff_disabled($1,true,'x')", [owner]), code('22023')));
  await as(owner, (c) => c.query("SELECT public.admin_set_staff_disabled($1,false,'ac enable')", [gone]));
  assert.deepEqual(await perms(gone), ['support.manage']);
  t.check('disable: admin loses all access at once, sessions and push subscriptions are removed, only Owner can (not self); enable restores');

  // password / 2FA reset
  await client.query("INSERT INTO auth.sessions(id,user_id) VALUES(gen_random_uuid(),$1)", [chat]);
  await client.query("INSERT INTO auth.mfa_factors(id,user_id) VALUES(gen_random_uuid(),$1)", [chat]);
  await as(owner, (c) => assert.rejects(() => c.query('SELECT public.admin_staff_security_reset($1,$2,true)', [chat, owner]), code('42501')));
  await client.query('SELECT public.admin_staff_security_reset($1,$2,true)', [chat, owner]);
  assert.equal(Number((await one('SELECT count(*) n FROM auth.sessions WHERE user_id=$1', [chat])).n), 0);
  assert.equal(Number((await one('SELECT count(*) n FROM auth.mfa_factors WHERE user_id=$1', [chat])).n), 0);
  t.check('password reset ends old sessions; 2FA reset removes factors; service role only');

  // grants on the new functions
  for (const fn of ['admin_staff_access_list()','admin_set_staff_access(uuid,text[],text)','admin_set_staff_disabled(uuid,boolean,text)']) {
    const r = await one("SELECT has_function_privilege('anon',$1::regprocedure,'execute') a, has_function_privilege('authenticated',$1::regprocedure,'execute') b", ['public.' + fn]);
    assert.equal(r.a, false); assert.equal(r.b, true);
  }
  for (const fn of ['admin_staff_seed_noaccess(uuid,uuid)','admin_staff_security_reset(uuid,uuid,boolean)']) {
    const r = await one("SELECT has_function_privilege('anon',$1::regprocedure,'execute') a, has_function_privilege('authenticated',$1::regprocedure,'execute') b, has_function_privilege('service_role',$1::regprocedure,'execute') c", ['public.' + fn]);
    assert.deepEqual([r.a, r.b, r.c], [false, false, true]);
  }
  t.check('new functions: no anon access; service-only ones closed to signed-in users');

  // rollback restores the old definitions and policies
  await client.query('SELECT admin_core.rollback_access_control()');
  const back = await one("SELECT pg_get_functiondef((SELECT oid FROM pg_proc WHERE proname='admin_adjust_cash' AND pronamespace='public'::regnamespace LIMIT 1)) d, (SELECT qual FROM pg_policies WHERE tablename='cash_wallets' AND policyname='cash_wallets_read') q");
  assert.ok(!back.d.includes('admin_core.require') && !String(back.q).includes('admin_can'));
  t.check('rollback restores the previous functions and row policies');
  return t.count;
}
