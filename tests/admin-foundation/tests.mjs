import assert from 'node:assert/strict';
import crypto from 'node:crypto';

export async function runAdminFoundationTests(client) {
  let checks = 0;
  let phone = 500;
  const pass = (label) => { checks += 1; console.log(`PASS ${label}`); };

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
  const denied = (e) => e.code === '42501';
  const invalid = (e) => e.code === '22023';
  const auditCount = async () => Number((await client.query('SELECT count(*) FROM admin_core.audit_log')).rows[0].count);

  const owner = await account('admin');
  const second = await account('admin');
  const guest = await account('a');
  const listener = await account('b');

  // Live behaviour before any staff role: every MFA admin has full access.
  await as(owner, async (c) => {
    const perms = (await c.query('SELECT public.admin_permissions() p')).rows[0].p;
    assert.ok(perms.includes('staff.manage') && perms.includes('rates.manage'));
  });
  pass('admin without staff row keeps full access (live behaviour)');

  await as(owner, async (c) => {
    assert.deepEqual((await c.query('SELECT public.admin_permissions() p')).rows[0].p, []);
  }, 'aal1');
  pass('admin without MFA (aal1) gets no permissions');

  for (const [label, id] of [['guest', guest], ['listener', listener]]) {
    await as(id, async (c) => {
      assert.deepEqual((await c.query('SELECT public.admin_permissions() p')).rows[0].p, []);
      await assert.rejects(() => c.query("SELECT public.admin_set_feature_flag('auth.registration_otp_enabled',true,100,array['a'],'1.0.0',false,'x')"), denied);
      await assert.rejects(() => c.query("SELECT public.admin_set_app_setting('maintenance','{\"enabled\":true,\"roles\":[\"a\"],\"message\":\"\"}','x')"), denied);
      await assert.rejects(() => c.query('SELECT * FROM public.admin_audit_log()'), denied);
      await assert.rejects(() => c.query("SELECT public.admin_record_audit('notice.publish','notice','x','x',null,null)"), denied);
      await assert.rejects(() => c.query('SELECT * FROM admin_core.audit_log'), denied);
      await assert.rejects(() => c.query('SELECT * FROM admin_core.feature_flags'), denied);
    });
    pass(`${label} cannot use any admin RPC or read admin tables`);
  }

  await asAnon(async (c) => {
    await assert.rejects(() => c.query('SELECT public.admin_permissions()'), denied);
    const config = (await c.query('SELECT public.app_runtime_config() c')).rows[0].c;
    assert.equal(config.maintenance.enabled, false);
    assert.deepEqual(config.flags, {});
    assert.equal(config.termsVersion.version, '2026-12-01');
  });
  pass('anon can read only the public runtime config; maintenance OFF by default');

  // Feature flag with mandatory reason and audit.
  await as(owner, async (c) => {
    await assert.rejects(() => c.query("SELECT public.admin_set_feature_flag('auth.registration_otp_enabled',true,100,array['a','b'],'1.0.0',false,'  ')"), invalid);
    await assert.rejects(() => c.query("SELECT public.admin_set_feature_flag('auth.registration_otp_enabled',true,101,array['a'],'1.0.0',false,'r')"), (e) => e.code === '23514');
    await assert.rejects(() => c.query("SELECT public.admin_set_feature_flag('auth.registration_otp_enabled',true,100,array['x'],'1.0.0',false,'r')"), (e) => e.code === '23514');
    await c.query("SELECT public.admin_set_feature_flag('auth.registration_otp_enabled',false,100,array['a','b'],'1.0.0',false,'Keep OTP off')");
    await c.query("SELECT public.admin_set_feature_flag('auth.registration_otp_enabled',false,50,array['a','b'],'1.0.0',true,'Kill switch test')");
  });
  const flagAudit = (await client.query("SELECT * FROM admin_core.audit_log WHERE action='feature_flag.set' ORDER BY id")).rows;
  assert.equal(flagAudit.length, 2);
  assert.equal(flagAudit[0].before_value, null);
  assert.equal(flagAudit[1].before_value.rollout_percent, 100);
  assert.equal(flagAudit[1].after_value.kill_switch, true);
  assert.equal(flagAudit[1].actor_id, owner);
  pass('feature flag change needs a reason, is validated and audited with before/after');

  // Maintenance + terms validation.
  await as(owner, async (c) => {
    await assert.rejects(() => c.query("SELECT public.admin_set_app_setting('maintenance','{\"enabled\":true,\"roles\":[\"admin\"],\"message\":\"\"}','r')"), invalid);
    await assert.rejects(() => c.query("SELECT public.admin_set_app_setting('maintenance','{\"enabled\":\"yes\",\"roles\":[\"a\"],\"message\":\"\"}','r')"), invalid);
    await assert.rejects(() => c.query("SELECT public.admin_set_app_setting('maintenance','{\"enabled\":true,\"roles\":[\"a\"],\"message\":\"\",\"extra\":1}','r')"), invalid);
    await assert.rejects(() => c.query("SELECT public.admin_set_app_setting('coins','{}','r')"), invalid);
    await assert.rejects(() => c.query("SELECT public.admin_set_app_setting('terms_version','{\"version\":\"v2\",\"effective_at\":null}','r')"), invalid);
    await c.query("SELECT public.admin_set_app_setting('maintenance','{\"enabled\":true,\"roles\":[\"a\",\"b\"],\"message\":\"Server update\"}','Planned update')");
    await c.query("SELECT public.admin_set_app_setting('terms_version','{\"version\":\"2026-12-14\",\"effective_at\":\"2026-12-20T00:00:00+06:00\"}','New terms')");
  });
  await asAnon(async (c) => {
    const config = (await c.query('SELECT public.app_runtime_config() c')).rows[0].c;
    assert.equal(config.maintenance.enabled, true);
    assert.equal(config.flags['auth.registration_otp_enabled'].killSwitch, true);
    assert.equal(config.termsVersion.version, '2026-12-14');
  });
  pass('maintenance mode and terms version validate input and reach apps via runtime config');

  // RBAC: narrow the second admin to support.
  await as(owner, async (c) => {
    await assert.rejects(() => c.query("SELECT public.admin_set_staff_roles($1,array['owner'],'')", [second]), invalid);
    await assert.rejects(() => c.query("SELECT public.admin_set_staff_roles($1,array['support'],'r')", [guest]), invalid);
    await assert.rejects(() => c.query("SELECT public.admin_set_staff_roles($1,array['superuser'],'r')", [second]), (e) => e.code === '23514');
    await assert.rejects(() => c.query("SELECT public.admin_set_staff_roles($1,array['finance'],'r')", [owner]), invalid);
    await c.query("SELECT public.admin_set_staff_roles($1,array['owner'],'Owner')", [owner]);
    await c.query("SELECT public.admin_set_staff_roles($1,array['support'],'Support desk only')", [second]);
    const staff = (await c.query('SELECT * FROM public.admin_staff_list()')).rows;
    assert.equal(staff.length, 2);
  });
  await as(second, async (c) => {
    const perms = (await c.query('SELECT public.admin_permissions() p')).rows[0].p;
    assert.deepEqual(perms, ['rates.read', 'users.read']);
    await assert.rejects(() => c.query("SELECT public.admin_set_feature_flag('ux.haptics',true,100,array['a'],'1.0.0',false,'r')"), denied);
    await assert.rejects(() => c.query("SELECT public.admin_set_app_setting('maintenance','{\"enabled\":false,\"roles\":[\"a\"],\"message\":\"\"}','r')"), denied);
    await assert.rejects(() => c.query('SELECT * FROM public.admin_audit_log()'), denied);
    await assert.rejects(() => c.query("SELECT public.admin_set_staff_roles($1,array['owner'],'self promote')", [second]), denied);
  });
  pass('staff roles restrict a support admin; roles cannot be self-promoted or invalid');

  await as(second, async (c) => {
    await c.query("SELECT public.admin_record_audit('account.suspend','account',$1,'Abuse report',null,'{\"status\":\"suspended\"}')", [guest]);
    await assert.rejects(() => c.query("SELECT public.admin_record_audit('wallet.drain','account',$1,'r',null,null)", [guest]), invalid);
  });
  const clientEntry = (await client.query("SELECT * FROM admin_core.audit_log WHERE source='client'")).rows;
  assert.equal(clientEntry.length, 1);
  assert.equal(clientEntry[0].actor_id, second);
  pass('client-side audit entries only accept known actions and record the real actor');

  await as(owner, async (c) => {
    const rows = (await c.query('SELECT * FROM public.admin_audit_log(null, 3)')).rows;
    assert.equal(rows.length, 3);
    assert.ok(rows[0].id > rows[1].id);
    const older = (await c.query('SELECT * FROM public.admin_audit_log($1, 200)', [rows[2].id])).rows;
    assert.ok(older.every((r) => r.id < rows[2].id));
  });
  pass('audit log pages newest first');

  const before = await auditCount();
  await assert.rejects(() => client.query("UPDATE admin_core.audit_log SET reason='edited'"), denied);
  await assert.rejects(() => client.query('DELETE FROM admin_core.audit_log'), denied);
  await assert.rejects(() => client.query('TRUNCATE admin_core.audit_log'), denied);
  assert.equal(await auditCount(), before);
  pass('audit log is append-only even for the database owner');

  // Live objects untouched.
  const liveRates = (await client.query('SELECT count(*) FROM public.cash_rates')).rows[0].count;
  assert.equal(Number(liveRates), 0);
  const isAdminDef = (await client.query("SELECT pg_get_functiondef('public.is_admin()'::regprocedure) d")).rows[0].d;
  assert.match(isAdminDef, /aal2/);
  pass('migration leaves live tables and is_admin() unchanged');

  return checks;
}
