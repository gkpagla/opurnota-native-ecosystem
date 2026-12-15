// Journey 9: fixes from the 2026-12-15 security review (docs/security/2026-12-15-payout-auth-review.md).
// OTP SMS pumping cap, and server-side staff permissions on the live admin money/rate RPCs.
import assert from 'node:assert/strict';

export default async function security(w) {
  const { client, one, rows, as, account, rate, code, msg, uuid } = w;
  const t = w.counter('security');

  // OTP hourly caps ------------------------------------------------------------------------------
  const flagBefore = await one("SELECT enabled, locked_off, kill_switch FROM growth.feature_flags WHERE key='auth.registration_otp_enabled'");
  const intlBefore = await one("SELECT enabled, locked_off, kill_switch FROM growth.feature_flags WHERE key='auth.international_phone_enabled'");
  const settingsBefore = await one('SELECT otp_max_global_hour, otp_max_intl_hour FROM account_guard.settings');
  await client.query("UPDATE growth.feature_flags SET enabled=true, locked_off=false, kill_switch=false WHERE key='auth.registration_otp_enabled'");
  await client.query("INSERT INTO account_guard.sms_provider(provider,sender,secret_local,key_hint,configured_by,last_test_ok) VALUES ('bulksmsbd','e2e','{}','e2e!',gen_random_uuid(),true)");
  await client.query('DELETE FROM account_guard.otp_challenges');
  await client.query('UPDATE account_guard.settings SET otp_max_global_hour=10, otp_max_intl_hour=0');
  const issue = (identity) => client.query("SELECT * FROM public.account_guard_otp_issue_service($1,'a',NULL)", [identity]);
  for (let i = 0; i < 10; i += 1) await issue(`0171${String(9000000 + i)}`);
  await assert.rejects(() => issue('01719999999'), msg('otp_busy'));
  t.check('registration codes stop at the hourly cap, so rotating phone numbers cannot run up the SMS bill');
  await client.query('DELETE FROM account_guard.otp_challenges');
  await client.query("UPDATE growth.feature_flags SET enabled=true, locked_off=false, kill_switch=false WHERE key='auth.international_phone_enabled'");
  await assert.rejects(() => issue('00447700900123'), msg('otp_busy'));
  await issue('01719999999');
  t.check('international codes have their own (lower) hourly cap; Bangladesh numbers still work');
  await client.query('DELETE FROM account_guard.otp_challenges');
  await client.query('DELETE FROM account_guard.sms_provider');
  await client.query('UPDATE account_guard.settings SET otp_max_global_hour=$1, otp_max_intl_hour=$2', [settingsBefore.otp_max_global_hour, settingsBefore.otp_max_intl_hour]);
  for (const [key, before] of [['auth.registration_otp_enabled', flagBefore], ['auth.international_phone_enabled', intlBefore]]) {
    await client.query('UPDATE growth.feature_flags SET enabled=$2, locked_off=$3, kill_switch=$4 WHERE key=$1', [key, before.enabled, before.locked_off, before.kill_switch]);
  }

  // Staff permissions on the live admin RPCs (20261217000200) ----------------------------------------
  const owner = await account('admin', { nickname: 'Synthetic sec owner' });
  const support = await account('admin', { nickname: 'Synthetic sec support' });
  const viewer = await account('admin', { nickname: 'Synthetic sec viewer' });
  const finance = await account('admin', { nickname: 'Synthetic sec finance' });
  for (const [id, role] of [[owner, 'owner'], [support, 'support'], [viewer, 'viewer'], [finance, 'finance']]) {
    await client.query('INSERT INTO admin_core.staff_roles(user_id, roles, updated_by) VALUES ($1, ARRAY[$2], $1) ON CONFLICT (user_id) DO UPDATE SET roles = EXCLUDED.roles', [id, role]);
  }
  const guest = await account('a', { balance: 1_000 });
  const audio = await rate('audio');
  const live = [
    ["SELECT public.admin_adjust_cash($1,$2,100000,'console')", [uuid(), guest]],
    ["SELECT public.admin_set_cash_rate('audio',1)", []],
    ["SELECT public.admin_set_listener_rate('audio',1)", []],
    ["SELECT public.admin_set_account_suspended($1,true,'console')", [guest]],
    ["SELECT public.admin_set_user_verified($1,false)", [guest]],
    ["SELECT public.admin_review_cash($1,'rejected')", [uuid()]],
    ["SELECT public.admin_group_message('a',$1,'spam',1)", [uuid()]],
    ["SELECT * FROM public.admin_cash_requests('withdrawal',0)", []],
  ];
  for (const who of [support, viewer, owner]) {
    for (const [sql, params] of live) await as(who, (c) => assert.rejects(() => c.query(sql, params), code('42501'), `${sql} must be locked`));
  }
  t.check('the live admin write RPCs (wallet credit, rates, suspend, verify, cash review, message to all) and the full-number cash queue cannot be called directly by any staff, owner included');

  await as(support, async (c) => {
    await assert.rejects(() => c.query("SELECT public.admin_set_rate_checked('customer','audio',$1,'support tries')", [audio.customer_paisa + 1]), code('42501'));
    await assert.rejects(() => c.query("SELECT public.admin_wallet_credit($1,$2,100000,'support tries')", [uuid(), guest]), code('42501'));
    await assert.rejects(() => c.query("SELECT public.admin_set_suspended_checked($1,true,'support tries')", [guest]), code('42501'));
    await assert.rejects(() => c.query("SELECT public.admin_group_message_checked('a',$1,'spam',1)", [uuid()]), code('42501'));
    await assert.rejects(() => c.query("SELECT * FROM public.admin_cash_requests_checked('withdrawal',0)"), code('42501'));
  });
  await as(viewer, async (c) => {
    await assert.rejects(() => c.query("SELECT public.admin_set_verified_checked($1,false,'viewer tries')", [guest]), code('42501'));
    await assert.rejects(() => c.query("SELECT * FROM public.admin_cash_bonus_round_checked('2026-11-01',true,'viewer tries')"), code('42501'));
    await assert.rejects(() => c.query("SELECT * FROM public.admin_agora_settings_checked('x',NULL,false,'viewer tries')"), code('42501'));
    assert.ok(Array.isArray((await c.query("SELECT * FROM public.admin_cash_requests_checked('withdrawal',0)")).rows));
  });
  assert.equal(await w.wallet(guest), 1_000);
  t.check('support / viewer cannot change money, rates, accounts, messages or call keys through the checked RPCs; viewer can read the cash queue');

  await as(finance, async (c) => {
    await assert.rejects(() => c.query("SELECT public.admin_set_rate_checked('listener','audio',$1,' ')", [audio.listener_paisa + 1]), msg('Reason required'));
    await c.query("SELECT public.admin_set_rate_checked('listener','audio',$1,'e2e listener raise')", [audio.listener_paisa + 1]);
    await c.query("SELECT public.admin_set_rate_checked('listener','audio',$1,'e2e listener restore')", [audio.listener_paisa]);
    await assert.rejects(() => c.query("SELECT public.admin_set_suspended_checked($1,true,'finance tries')", [guest]), code('42501'));
  });
  assert.equal((await rate('audio')).listener_paisa, audio.listener_paisa);
  await as(owner, async (c) => {
    await c.query("SELECT public.admin_set_verified_checked($1,false,'e2e documents expired')", [guest]);
    await c.query("SELECT public.admin_set_verified_checked($1,true,'e2e documents renewed')", [guest]);
    await assert.rejects(() => c.query("SELECT public.admin_set_suspended_checked($1,true,'self')", [owner]), msg('You cannot change your own account'));
  });
  const actions = (await rows("SELECT action, reason, actor_id FROM admin_core.audit_log WHERE action IN ('rate.listener_set','account.unverify','account.verify') AND reason LIKE 'e2e %' ORDER BY id")).map((r) => `${r.action}:${r.actor_id === finance || r.actor_id === owner}`);
  assert.deepEqual(actions, ['rate.listener_set:true', 'rate.listener_set:true', 'account.unverify:true', 'account.verify:true']);
  t.check('finance changes rates, owner changes verification, each in one transaction with its audit entry; nobody can suspend themselves');
  await client.query('DELETE FROM admin_core.staff_roles');

  return t.count;
}
