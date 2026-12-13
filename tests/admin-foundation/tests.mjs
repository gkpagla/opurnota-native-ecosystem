import assert from 'node:assert/strict';
import crypto from 'node:crypto';

let phone = 500;
const accounts = {};

function helpers(client) {
  const pass = (label) => console.log(`PASS ${label}`);
  async function account(role) {
    const id = crypto.randomUUID();
    await client.query('INSERT INTO auth.users(id) VALUES($1)', [id]);
    await client.query('INSERT INTO public.profiles(id,nickname,phone,role,is_verified) VALUES($1,$2,$3,$4,true)',
      [id, `Synthetic ${role} ${phone}`, `017${String(phone++).padStart(8, '0')}`, role]);
    return id;
  }
  async function as(id, callback, aal = 'aal2') {
    await client.query("SELECT set_config('request.jwt.claims',$1,false)", [JSON.stringify({ sub: id, role: 'authenticated', aal })]);
    await client.query('SET ROLE authenticated');
    try { return await callback(client); } finally { await client.query('RESET ROLE'); }
  }
  async function asAnon(callback) {
    await client.query("SELECT set_config('request.jwt.claims','{}',false)");
    await client.query('SET ROLE anon');
    try { return await callback(client); } finally { await client.query('RESET ROLE'); }
  }
  return { pass, account, as, asAnon };
}

const denied = (e) => e.code === '42501';
const invalid = (e) => e.code === '22023';
const MAINTENANCE_ON = '{"enabled":true,"roles":["a","b"],"message":"Server update"}';

export async function runAdminFoundationTests(client) {
  const { pass, account, as, asAnon } = helpers(client);
  let checks = 0;
  const ok = (label) => { checks += 1; pass(label); };
  const auditCount = async () => Number((await client.query('SELECT count(*) FROM admin_core.audit_log')).rows[0].count);

  const owner = accounts.owner = await account('admin');
  const second = await account('admin');
  const guest = await account('a');
  const listener = await account('b');

  await as(owner, async (c) => {
    const perms = (await c.query('SELECT public.admin_permissions() p')).rows[0].p;
    assert.ok(perms.includes('staff.manage') && perms.includes('rates.manage'));
  });
  ok('admin without staff row keeps full access (live behaviour)');

  await as(owner, async (c) => {
    assert.deepEqual((await c.query('SELECT public.admin_permissions() p')).rows[0].p, []);
    await assert.rejects(() => c.query(`SELECT public.admin_set_app_setting('maintenance','${MAINTENANCE_ON}','x')`), denied);
  }, 'aal1');
  ok('admin without MFA (aal1) gets no permissions');

  for (const [label, id] of [['guest', guest], ['listener', listener]]) {
    await as(id, async (c) => {
      assert.deepEqual((await c.query('SELECT public.admin_permissions() p')).rows[0].p, []);
      await assert.rejects(() => c.query(`SELECT public.admin_set_app_setting('maintenance','${MAINTENANCE_ON}','x')`), denied);
      await assert.rejects(() => c.query('SELECT * FROM public.admin_audit_log()'), denied);
      await assert.rejects(() => c.query('SELECT * FROM public.admin_staff_list()'), denied);
      await assert.rejects(() => c.query("SELECT public.admin_record_audit('notice.publish','notice','x','x',null,null)"), denied);
      await assert.rejects(() => c.query('SELECT * FROM admin_core.audit_log'), denied);
      await assert.rejects(() => c.query('SELECT * FROM admin_core.app_settings'), denied);
    });
    ok(`${label} cannot use any admin RPC or read admin tables`);
  }

  await asAnon(async (c) => {
    await assert.rejects(() => c.query('SELECT public.admin_permissions()'), denied);
    const config = (await c.query('SELECT public.app_runtime_config() c')).rows[0].c;
    assert.equal(config.maintenance.enabled, false);
    assert.deepEqual(config.flags, {});
    assert.equal(config.termsVersion, null);
  });
  ok('anon reads only the runtime config; maintenance OFF; no flags/terms without the V3 schema');

  await as(owner, async (c) => {
    await assert.rejects(() => c.query(`SELECT public.admin_set_app_setting('maintenance','${MAINTENANCE_ON}','  ')`), invalid);
    await assert.rejects(() => c.query("SELECT public.admin_set_app_setting('maintenance','{\"enabled\":true,\"roles\":[\"admin\"],\"message\":\"\"}','r')"), invalid);
    await assert.rejects(() => c.query("SELECT public.admin_set_app_setting('maintenance','{\"enabled\":\"yes\",\"roles\":[\"a\"],\"message\":\"\"}','r')"), invalid);
    await assert.rejects(() => c.query("SELECT public.admin_set_app_setting('maintenance','{\"enabled\":true,\"roles\":[\"a\"],\"message\":\"\",\"extra\":1}','r')"), invalid);
    await assert.rejects(() => c.query("SELECT public.admin_set_app_setting('terms_version','{}','r')"), invalid);
    await c.query(`SELECT public.admin_set_app_setting('maintenance','${MAINTENANCE_ON}','Planned update')`);
  });
  await asAnon(async (c) => {
    assert.equal((await c.query('SELECT public.app_runtime_config() c')).rows[0].c.maintenance.enabled, true);
  });
  const settingAudit = (await client.query("SELECT * FROM admin_core.audit_log WHERE action='app_setting.set'")).rows;
  assert.equal(settingAudit.length, 1);
  assert.equal(settingAudit[0].before_value.enabled, false);
  assert.equal(settingAudit[0].after_value.enabled, true);
  assert.equal(settingAudit[0].reason, 'Planned update');
  ok('maintenance needs a reason, validates input, reaches apps and is audited with before/after');

  await as(owner, async (c) => {
    await assert.rejects(() => c.query("SELECT public.admin_set_staff_roles($1,array['owner'],'')", [second]), invalid);
    await assert.rejects(() => c.query("SELECT public.admin_set_staff_roles($1,array['support'],'r')", [guest]), invalid);
    await assert.rejects(() => c.query("SELECT public.admin_set_staff_roles($1,array['superuser'],'r')", [second]), (e) => e.code === '23514');
    await assert.rejects(() => c.query("SELECT public.admin_set_staff_roles($1,array['finance'],'r')", [owner]), invalid);
    await c.query("SELECT public.admin_set_staff_roles($1,array['owner'],'Owner')", [owner]);
    await c.query("SELECT public.admin_set_staff_roles($1,array['support'],'Support desk only')", [second]);
    assert.equal((await c.query('SELECT * FROM public.admin_staff_list()')).rows.length, 2);
  });
  await as(second, async (c) => {
    assert.deepEqual((await c.query('SELECT public.admin_permissions() p')).rows[0].p, ['rates.read', 'users.read']);
    await assert.rejects(() => c.query(`SELECT public.admin_set_app_setting('maintenance','${MAINTENANCE_ON}','r')`), denied);
    await assert.rejects(() => c.query('SELECT * FROM public.admin_audit_log()'), denied);
    await assert.rejects(() => c.query("SELECT public.admin_set_staff_roles($1,array['owner'],'self promote')", [second]), denied);
  });
  ok('staff roles restrict a support admin; roles cannot be self-promoted or invalid');

  const third = await account('admin');
  await as(owner, async (c) => {
    assert.ok((await c.query('SELECT public.admin_permissions() p')).rows[0].p.includes('rewards.manage'));
    await c.query("SELECT public.admin_set_staff_roles($1,array['finance'],'Finance desk')", [third]);
  });
  await as(third, async (c) => {
    assert.deepEqual((await c.query('SELECT public.admin_permissions() p')).rows[0].p,
      ['audit.read', 'rates.manage', 'rates.read', 'rewards.manage', 'rewards.read', 'users.read']);
  });
  await as(second, async (c) => {
    const perms = (await c.query('SELECT public.admin_permissions() p')).rows[0].p;
    assert.ok(!perms.includes('rewards.read') && !perms.includes('rewards.manage'));
  });
  ok('reward money permission: owner and finance manage, support cannot see rewards');

  await as(second, async (c) => {
    await c.query("SELECT public.admin_record_audit('account.suspend','account',$1,'Abuse report',null,'{\"status\":\"suspended\"}')", [guest]);
    await assert.rejects(() => c.query("SELECT public.admin_record_audit('wallet.drain','account',$1,'r',null,null)", [guest]), invalid);
  });
  const clientEntry = (await client.query("SELECT * FROM admin_core.audit_log WHERE source='client'")).rows;
  assert.equal(clientEntry.length, 1);
  assert.equal(clientEntry[0].actor_id, second);
  ok('client-side audit entries only accept known actions and record the real actor');

  await as(owner, async (c) => {
    const first = (await c.query('SELECT * FROM public.admin_audit_log(null, null, 2)')).rows;
    assert.equal(first.length, 2);
    const last = first[1];
    const rest = (await c.query('SELECT * FROM public.admin_audit_log($1, $2, 200)', [last.created_at, last.cursor_key])).rows;
    const all = (await c.query('SELECT * FROM public.admin_audit_log(null, null, 200)')).rows;
    assert.deepEqual([...first, ...rest].map((r) => r.cursor_key), all.map((r) => r.cursor_key));
  });
  ok('audit log pages newest first without gaps or repeats');

  const before = await auditCount();
  await assert.rejects(() => client.query("UPDATE admin_core.audit_log SET reason='edited'"), denied);
  await assert.rejects(() => client.query('DELETE FROM admin_core.audit_log'), denied);
  await assert.rejects(() => client.query('TRUNCATE admin_core.audit_log'), denied);
  assert.equal(await auditCount(), before);
  ok('audit log is append-only even for the database owner');

  assert.equal(Number((await client.query('SELECT count(*) FROM public.cash_rates')).rows[0].count), 0);
  assert.match((await client.query("SELECT pg_get_functiondef('public.is_admin()'::regprocedure) d")).rows[0].d, /aal2/);
  ok('migration leaves live tables and is_admin() unchanged');

  return checks;
}

/** Runs after the V3 growth migration (PR 8) is loaded on top of the admin foundation. */
export async function runGrowthIntegrationTests(client) {
  const { pass, as, asAnon } = helpers(client);
  let checks = 0;
  const ok = (label) => { checks += 1; pass(label); };
  const owner = accounts.owner;

  await asAnon(async (c) => {
    const config = (await c.query('SELECT public.app_runtime_config() c')).rows[0].c;
    assert.ok(Object.keys(config.flags).length > 0);
    assert.equal(config.flags['opportunity.cash_rewards_enabled'].enabled, false);
    assert.deepEqual(Object.keys(config.flags['terminology.session_mode_v3']).sort(), ['allowedRoles', 'enabled', 'killSwitch', 'minAppVersion', 'rolloutPercent']);
    assert.equal(config.termsVersion, null);
  });
  ok('runtime config reads flags from growth.feature_flags; unpublished terms stay null');

  await as(owner, async (c) => {
    await c.query("SELECT public.v3_admin_configure_feature_flag('terminology.session_mode_v3', null, 50, null, null, true, 'Kill switch test')");
  });
  await asAnon(async (c) => {
    const flag = (await c.query('SELECT public.app_runtime_config() c')).rows[0].c.flags['terminology.session_mode_v3'];
    assert.equal(flag.killSwitch, true);
    assert.equal(flag.rolloutPercent, 50);
  });
  ok('kill switch set through the V3 RPC shows up in the runtime config');

  await as(owner, async (c) => {
    const rows = (await c.query('SELECT * FROM public.admin_audit_log(null, null, 200)')).rows;
    const growth = rows.find((r) => r.source === 'growth' && r.action === 'feature_flag.configure');
    assert.ok(growth, 'growth audit entry missing');
    assert.equal(growth.target_id, 'terminology.session_mode_v3');
    assert.equal(growth.after_value.kill_switch, true);
    assert.equal(growth.before_value.kill_switch, false);
    assert.ok(rows.some((r) => r.source === 'rpc'));
    for (let i = 1; i < rows.length; i += 1) assert.ok(rows[i - 1].created_at >= rows[i].created_at);
  });
  ok('admin audit log merges growth.audit_log entries, newest first');

  return checks;
}
