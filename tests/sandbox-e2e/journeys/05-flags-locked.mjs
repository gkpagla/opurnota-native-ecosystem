// Journey 5: feature flags. Money flags stay locked OFF; Admin can steer the rest with a reason and an audit
// entry; the app's flag resolver, fed with the server runtime config, gives the same answer as the server.
import assert from 'node:assert/strict';
import { FeatureFlagResolver, FEATURE_FLAGS } from '@opurnota/feature-flags';

const MONEY_LOCKED = [
  'opportunity.cash_rewards_enabled', 'opportunity.referral_rewards_enabled', 'calls.scheduled_bookings',
  'gamification.badges_streaks', 'wallet.tips_additive',
];

export default async function flags(w) {
  const { client, rows, one, as, asAnon, account, code, msg } = w;
  const t = w.counter('flags');
  const admin = await account('admin');
  const guest = await account('a');
  const listener = await account('b');

  const locked = await rows('SELECT key FROM growth.feature_flags WHERE locked_off ORDER BY key');
  assert.deepEqual(locked.map((r) => r.key), [...MONEY_LOCKED].sort());
  assert.equal(Number((await one('SELECT count(*) FROM growth.feature_flags WHERE locked_off AND enabled')).count), 0);
  t.check(`exactly the ${MONEY_LOCKED.length} money flags are locked, all OFF`);

  for (const key of MONEY_LOCKED) {
    await as(admin, (c) => assert.rejects(() => c.query('SELECT public.v3_admin_set_feature_flag($1,true,$2)', [key, 'e2e try to enable money flag']), msg('flag_locked_off')));
    await as(admin, (c) => assert.rejects(() => c.query('SELECT public.v3_admin_configure_feature_flag($1,true,100,NULL,NULL,false,$2)', [key, 'e2e try configure money flag']), msg('flag_locked_off')));
  }
  t.check('even a full admin (MFA) cannot switch a money flag ON through any RPC');
  await as(admin, (c) => assert.rejects(() => c.query('UPDATE growth.feature_flags SET enabled=true, locked_off=false'), code('42501')));
  await as(guest, (c) => assert.rejects(() => c.query('SELECT * FROM growth.feature_flags'), code('42501')));
  t.check('no client role can touch the flag table directly');

  const runtime = await asAnon((c) => c.query('SELECT public.app_runtime_config() c').then((r) => r.rows[0].c));
  for (const key of MONEY_LOCKED) assert.equal(runtime.flags[key].enabled, false, key);
  for (const who of [guest, listener]) {
    const mine = Object.fromEntries((await as(who, (c) => c.query('SELECT key, enabled FROM public.v3_feature_flags()'))).rows.map((r) => [r.key, r.enabled]));
    for (const key of MONEY_LOCKED) assert.equal(mine[key], false, key);
  }
  t.check('apps (signed out, Guest, Listener) all read the money flags as OFF');

  for (const key of MONEY_LOCKED) {
    if (FEATURE_FLAGS[key]) assert.equal(FEATURE_FLAGS[key].defaultEnabled, false, `client default for ${key}`);
  }
  t.check('the app registry also defaults every money flag to OFF (offline/first launch)');

  await as(listener, (c) => assert.rejects(() => c.query('SELECT public.v3_my_referral_code()'), msg('feature_off:opportunity.referral_rewards_enabled')));
  await as(guest, (c) => assert.rejects(() => c.query("SELECT public.v3_claim_referral('ABCDEFGH')"), msg('feature_off:opportunity.referral_rewards_enabled')));
  t.check('referral RPCs refuse while the referral flag is OFF');

  // Admin controls an ordinary flag: kill switch, role, rollout. Each change needs a reason and is audited.
  const audits = async () => Number((await one("SELECT count(*) FROM growth.audit_log WHERE action LIKE 'feature_flag.%'")).count);
  const before = await audits();
  await as(admin, (c) => assert.rejects(() => c.query("SELECT public.v3_admin_configure_feature_flag('ux.dark_theme',NULL,NULL,NULL,NULL,true,'no')"), msg('reason_required')));
  await as(admin, (c) => c.query("SELECT public.v3_admin_configure_feature_flag('ux.dark_theme',NULL,NULL,NULL,NULL,true,'e2e kill switch drill')"));
  assert.equal((await as(guest, (c) => c.query("SELECT enabled FROM public.v3_feature_flags() WHERE key='ux.dark_theme'"))).rows[0].enabled, false);
  await as(admin, (c) => c.query("SELECT public.v3_admin_configure_feature_flag('ux.dark_theme',NULL,NULL,NULL,NULL,false,'e2e kill switch drill done')"));
  assert.equal((await as(guest, (c) => c.query("SELECT enabled FROM public.v3_feature_flags() WHERE key='ux.dark_theme'"))).rows[0].enabled, true);
  assert.equal(await audits(), before + 2);
  t.check('kill switch turns a feature off for users at once and back on; both changes audited with reasons');

  const roleScoped = {};
  for (const id of [guest, listener]) {
    roleScoped[id] = (await as(id, (c) => c.query("SELECT enabled FROM public.v3_feature_flags() WHERE key='calls.native_incoming_ui'"))).rows[0].enabled;
  }
  assert.equal(roleScoped[guest], false);
  assert.equal(roleScoped[listener], true);
  t.check('Listener-only flag (native incoming ring screen) is ON for Listener, OFF for Guest');

  await as(admin, (c) => c.query("SELECT public.v3_admin_configure_feature_flag('social.favorites',true,0,NULL,NULL,false,'e2e rollout zero')"));
  assert.equal((await as(guest, (c) => c.query("SELECT enabled FROM public.v3_feature_flags() WHERE key='social.favorites'"))).rows[0].enabled, false);
  await as(admin, (c) => c.query("SELECT public.v3_admin_configure_feature_flag('social.favorites',false,100,NULL,NULL,false,'e2e rollout reset')"));
  t.check('rollout 0% keeps a flag off even when enabled');

  // Client resolver fed with the server runtime config agrees with the server for each user (100% rollout flags).
  const fresh = await asAnon((c) => c.query('SELECT public.app_runtime_config() c').then((r) => r.rows[0].c));
  for (const [id, role] of [[guest, 'a'], [listener, 'b']]) {
    const resolver = new FeatureFlagResolver();
    await resolver.applyRemoteFlags(fresh.flags);
    const server = (await as(id, (c) => c.query('SELECT key, enabled FROM public.v3_feature_flags()'))).rows;
    for (const { key, enabled } of server) {
      if (fresh.flags[key].rolloutPercent < 100) continue;
      assert.equal(resolver.isEnabled(key, { role, userId: id, appVersion: '1.0.0' }), enabled, `${role} ${key}`);
    }
  }
  t.check('app flag resolver + server runtime config = same ON/OFF as the server, for Guest and Listener');

  await t.knownIssue('app registry offline defaults match the server defaults for shared flags', async () => {
    const server = Object.fromEntries((await rows('SELECT key, enabled FROM growth.feature_flags')).map((r) => [r.key, r.enabled]));
    const differ = Object.values(FEATURE_FLAGS).filter((d) => d.key in server && d.defaultEnabled !== server[d.key]).map((d) => d.key);
    assert.deepEqual(differ, [], `client default ON but server OFF: ${differ.join(', ')}`);
  });

  // Maintenance mode is part of the same runtime config.
  await as(admin, (c) => c.query(`SELECT public.admin_set_app_setting('maintenance','{"enabled":true,"roles":["a"],"message":"e2e drill"}','e2e maintenance drill')`));
  assert.deepEqual((await asAnon((c) => c.query('SELECT public.app_runtime_config() c'))).rows[0].c.maintenance, { enabled: true, roles: ['a'], message: 'e2e drill' });
  await as(admin, (c) => c.query(`SELECT public.admin_set_app_setting('maintenance','{"enabled":false,"roles":["a","b"],"message":""}','e2e maintenance drill done')`));
  t.check('maintenance mode (Guest app only) reaches the apps through the runtime config, then off again');
  void client;
  return t.count;
}
