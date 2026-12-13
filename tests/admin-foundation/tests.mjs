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
    assert.deepEqual((await c.query('SELECT public.admin_permissions() p')).rows[0].p, ['bookings.read', 'rates.read', 'users.read']);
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
      ['audit.read', 'bookings.read', 'finance.export', 'finance.read', 'kyc.read', 'payouts.manage', 'payouts.read',
       'rates.manage', 'rates.read', 'rewards.manage', 'rewards.read', 'users.read', 'wallet.adjust']);
  });
  await as(second, async (c) => {
    const perms = (await c.query('SELECT public.admin_permissions() p')).rows[0].p;
    assert.ok(!perms.includes('rewards.read') && !perms.includes('rewards.manage'));
  });
  ok('reward money permission: owner and finance manage, support cannot see rewards');

  await as(second, async (c) => {
    // Support has users.read only: it cannot record an account action it could not do (LOW-1).
    await assert.rejects(() => c.query("SELECT public.admin_record_audit('account.suspend','account',$1,'Abuse report',null,null)", [guest]), denied);
    await assert.rejects(() => c.query("SELECT public.admin_record_audit('rate.customer_set','cash_rate','audio','r',null,null)"), denied);
  });
  await as(owner, async (c) => {
    await c.query("SELECT public.admin_record_audit('account.suspend','account',$1,'Abuse report',null,'{\"status\":\"suspended\"}')", [guest]);
    await assert.rejects(() => c.query("SELECT public.admin_record_audit('wallet.drain','account',$1,'r',null,null)", [guest]), invalid);
    await assert.rejects(() => c.query("SELECT public.admin_record_audit('wallet.credit','account',$1,'r',null,null)", [guest]), invalid);
  });
  const clientEntry = (await client.query("SELECT * FROM admin_core.audit_log WHERE source='client'")).rows;
  assert.equal(clientEntry.length, 1);
  assert.equal(clientEntry[0].actor_id, owner);
  ok('client-side audit entries need the matching permission, accept known actions only and record the real actor');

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

  accounts.finance = third;
  accounts.support = second;
  return checks;
}

/** KYC review, payout/wallet client audit and the new permissions (20261214020000_admin_operations.sql). */
export async function runOperationsTests(client) {
  const { pass, account, as } = helpers(client);
  let checks = 0;
  const ok = (label) => { checks += 1; pass(label); };
  const { owner, finance, support } = accounts;
  const listener = accounts.kycListener = await account('b');
  const minor = await account('b');
  const guest = await account('a');
  const adult = '1990-05-01';
  const tooYoung = new Date(Date.now() - 17 * 365.25 * 86400000).toISOString().slice(0, 10);

  await as(guest, async (c) => {
    await assert.rejects(() => c.query("SELECT public.kyc_submit('Rahim Uddin',$1,'nid','1234')", [adult]), denied);
  });
  await as(minor, async (c) => {
    await assert.rejects(() => c.query("SELECT public.kyc_submit('Young One',$1,'nid','1234')", [tooYoung]), invalid);
  });
  let requestId;
  await as(listener, async (c) => {
    await assert.rejects(() => c.query("SELECT public.kyc_submit('X',$1,'nid','1234')", [adult]), invalid);
    await assert.rejects(() => c.query("SELECT public.kyc_submit('Nodi Akter',$1,'selfie','1234')", [adult]), invalid);
    requestId = (await c.query("SELECT public.kyc_submit('Nodi Akter',$1,'nid','ab12') id", [adult])).rows[0].id;
    await assert.rejects(() => c.query("SELECT public.kyc_submit('Nodi Akter',$1,'nid','ab12')", [adult]), invalid);
    assert.equal((await c.query('SELECT * FROM public.kyc_my_status()')).rows[0].status, 'pending');
    await assert.rejects(() => c.query('SELECT * FROM public.admin_kyc_queue()'), denied);
    await assert.rejects(() => c.query('SELECT * FROM admin_core.kyc_requests'), denied);
  });
  ok('KYC submit: listener only, 18+, valid document, one open request; listener cannot see the queue');

  await as(support, async (c) => {
    await assert.rejects(() => c.query('SELECT * FROM public.admin_kyc_queue()'), denied);
  });
  await as(finance, async (c) => {
    const row = (await c.query('SELECT * FROM public.admin_kyc_queue()')).rows.find((r) => r.id === requestId);
    assert.equal(row.doc_last4, 'AB12');
    assert.ok(row.age >= 18);
    await assert.rejects(() => c.query("SELECT public.admin_review_kyc($1,'approve','ok')", [requestId]), denied);
  });
  await as(owner, async (c) => {
    await assert.rejects(() => c.query("SELECT public.admin_review_kyc($1,'approve','  ')", [requestId]), invalid);
    await assert.rejects(() => c.query("SELECT public.admin_review_kyc($1,'maybe','r')", [requestId]), invalid);
    await c.query("SELECT public.admin_review_kyc($1,'approve','NID original dekhechi')", [requestId]);
    await assert.rejects(() => c.query("SELECT public.admin_review_kyc($1,'reject','again')", [requestId]), invalid);
    const status = (await c.query('SELECT * FROM public.admin_kyc_status($1::uuid[])', [[listener, guest]])).rows;
    assert.deepEqual(Object.fromEntries(status.map((r) => [r.user_id, r.verified])), { [listener]: true, [guest]: false });
  });
  const kycAudit = (await client.query("SELECT * FROM admin_core.audit_log WHERE action='kyc.approve'")).rows;
  assert.equal(kycAudit.length, 1);
  assert.equal(kycAudit[0].actor_id, owner);
  assert.equal(kycAudit[0].target_id, listener);
  ok('KYC review: kyc.manage only, reason required, pending only, audited; status visible to payout reviewers');

  await as(owner, async (c) => {
    await c.query("SELECT public.admin_revoke_kyc($1,'Document jal')", [listener]);
    await assert.rejects(() => c.query("SELECT public.admin_revoke_kyc($1,'again')", [listener]), invalid);
    assert.equal((await c.query('SELECT verified FROM public.admin_kyc_status($1::uuid[])', [[listener]])).rows[0].verified, false);
  });
  await as(listener, async (c) => {
    const mine = (await c.query('SELECT * FROM public.kyc_my_status()')).rows[0];
    assert.equal(mine.status, 'revoked');
    assert.equal(mine.review_reason, 'Document jal');
    await c.query("SELECT public.kyc_submit('Nodi Akter',$1,'passport','X9Y8')", [adult]);
  });
  ok('KYC revoke is audited, listener sees why, and can submit again');

  const balance = async (id) => Number((await client.query('SELECT coalesce((SELECT balance_paisa FROM public.cash_wallets WHERE user_id=$1),0) b', [id])).rows[0].b);
  const creditId = crypto.randomUUID();
  await as(support, async (c) => {
    await assert.rejects(() => c.query('SELECT public.admin_wallet_credit($1,$2,5000,$3)', [creditId, guest, 'promo']), denied);
  });
  await as(finance, async (c) => {
    await assert.rejects(() => c.query('SELECT public.admin_wallet_credit($1,$2,5000,$3)', [creditId, guest, '  ']), invalid);
    await assert.rejects(() => c.query('SELECT public.admin_wallet_credit($1,$2,5000,$3)', [creditId, listener, 'listener']));
    await c.query('SELECT public.admin_wallet_credit($1,$2,5000,$3)', [creditId, guest, 'bKash delay compensation']);
    await c.query('SELECT public.admin_wallet_credit($1,$2,5000,$3)', [creditId, guest, 'bKash delay compensation']);
  });
  assert.equal(await balance(guest), 5000);
  const credits = (await client.query("SELECT * FROM admin_core.audit_log WHERE action='wallet.credit'")).rows;
  assert.equal(credits.length, 1);
  assert.equal(credits[0].actor_id, finance);
  assert.equal(credits[0].source, 'rpc');
  assert.equal(credits[0].after_value.paisa, 5000);
  ok('wallet credit wrapper: wallet.adjust + reason, live credit and audit together, retry credits once');

  await client.query('INSERT INTO public.cash_wallets(user_id,balance_paisa) VALUES($1,0) ON CONFLICT DO NOTHING', [listener]);
  const payout = crypto.randomUUID();
  const notDue = crypto.randomUUID();
  await client.query(`INSERT INTO public.cash_requests(id,user_id,kind,paisa,status,method,account,due_on,created_at)
    VALUES ($1,$3,'withdrawal',20000,'pending','bkash','01700000001',current_date - 1,now()),
           ($2,$3,'withdrawal',10000,'pending','bkash','01700000001',current_date + 5,now())`, [payout, notDue, listener]);
  await as(support, async (c) => {
    await assert.rejects(() => c.query("SELECT public.admin_review_cash_checked($1,'paid',null,'TRX1234','sent')", [payout]), denied);
  });
  await as(finance, async (c) => {
    await assert.rejects(() => c.query("SELECT public.admin_review_cash_checked($1,'paid',null,'TRX1234','')", [payout]), invalid);
    await assert.rejects(() => c.query("SELECT public.admin_review_cash_checked($1,'paid',null,'TRX1234','early')", [notDue]));
    await assert.rejects(() => c.query("SELECT public.admin_review_cash_checked($1,'paid',null,'bad ref!','sent')", [payout]));
    await c.query("SELECT public.admin_review_cash_checked($1,'paid',null,'trx1234','Sent via bKash')", [payout]);
    await assert.rejects(() => c.query("SELECT public.admin_review_cash_checked($1,'rejected',null,null,'again')", [payout]), invalid);
    await c.query("SELECT public.admin_review_cash_checked($1,'rejected',null,null,'Wrong number')", [notDue]);
  });
  const reviews = (await client.query("SELECT action, target_id, actor_id, after_value FROM admin_core.audit_log WHERE action LIKE 'cash.%' ORDER BY id")).rows;
  assert.deepEqual(reviews.map((r) => [r.action, r.target_id]), [['cash.withdrawal_paid', payout], ['cash.withdrawal_reject', notDue]]);
  assert.equal(reviews[0].after_value.ref, 'TRX1234');
  assert.ok(reviews.every((r) => r.actor_id === finance));
  assert.equal(await balance(listener), 10000);
  ok('cash review wrapper: payouts.manage + reason, live due/TrxID rules kept, audited once, reject refunds (live)');

  const lateAdmin = await account('admin');
  await as(lateAdmin, async (c) => {
    const perms = (await c.query('SELECT public.admin_permissions() p')).rows[0].p;
    assert.ok(perms.includes('audit.read') && !perms.includes('users.manage') && !perms.includes('staff.manage'));
    await assert.rejects(() => c.query('SELECT public.admin_wallet_credit($1,$2,100,$3)', [crypto.randomUUID(), guest, 'x']), denied);
  });
  ok('once an Owner is assigned, an admin without a staff role is a Viewer (MEDIUM-1)');

  const fn = (await client.query("SELECT pg_get_functiondef('public.admin_adjust_cash(uuid,uuid,bigint,text)'::regprocedure) d")).rows[0].d;
  assert.match(fn, /role = 'a'/);
  assert.equal((await client.query("SELECT to_regclass('admin_core.kyc_requests') IS NOT NULL ok")).rows[0].ok, true);
  ok('live cash RPCs untouched (admin_adjust_cash still Guest-only)');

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
    const growth = rows.find((r) => r.action === 'feature_flag.configure' && (r.source === 'growth' || (r.source === 'rpc' && r.target_type === 'growth')));
    assert.ok(growth, 'growth audit entry missing');
    assert.equal(growth.target_id, 'terminology.session_mode_v3');
    assert.equal(growth.after_value.kill_switch, true);
    assert.equal(growth.before_value.kill_switch, false);
    assert.ok(rows.some((r) => r.source === 'rpc'));
    for (let i = 1; i < rows.length; i += 1) assert.ok(rows[i - 1].created_at >= rows[i].created_at);
  });
  ok('admin audit log shows growth actions, newest first');

  // KYC approval keeps the V3 reward/referral KYC table in sync.
  const listener = accounts.kycListener;
  const req = (await client.query("SELECT id FROM admin_core.kyc_requests WHERE listener_id=$1 AND status='pending'", [listener])).rows[0].id;
  await as(owner, async (c) => {
    await c.query("SELECT public.admin_review_kyc($1,'approve','Passport original dekhechi')", [req]);
  });
  assert.equal((await client.query('SELECT growth.kyc_verified($1) v', [listener])).rows[0].v, true);
  await as(owner, async (c) => {
    await c.query("SELECT public.admin_revoke_kyc($1,'Recheck')", [listener]);
  });
  assert.equal((await client.query('SELECT growth.kyc_verified($1) v', [listener])).rows[0].v, false);
  ok('KYC approve/revoke updates growth.kyc_verified_listeners for V3 reward release');

  return checks;
}

/** Finance reports and settlement (20261216000000_finance_reports.sql): read-only, finance.read / finance.export. */
export async function runFinanceTests(client) {
  const { pass, account, as } = helpers(client);
  let checks = 0;
  const ok = (label) => { checks += 1; pass(label); };
  const { owner, finance, support } = accounts;
  const viewer = await account('admin');
  const guest = await account('a');
  const listener = await account('b');
  await as(owner, (c) => c.query("SELECT public.admin_set_staff_roles($1,array['viewer'],'Read-only auditor')", [viewer]));

  const today = (await client.query("SELECT (now() AT TIME ZONE 'Asia/Dhaka')::date::text d")).rows[0].d;
  const monthStart = `${today.slice(0, 8)}01`;

  await as(finance, async (c) => {
    const perms = (await c.query('SELECT public.admin_permissions() p')).rows[0].p;
    assert.ok(perms.includes('finance.read') && perms.includes('finance.export'));
  });
  await as(support, async (c) => {
    await assert.rejects(() => c.query('SELECT * FROM public.admin_finance_report($1,$1)', [today]), denied);
    await assert.rejects(() => c.query('SELECT public.admin_finance_summary($1,$1)', [today]), denied);
    await assert.rejects(() => c.query('SELECT * FROM public.admin_finance_settlement($1,$1)', [today]), denied);
  });
  for (const id of [guest, listener]) {
    await as(id, async (c) => {
      await assert.rejects(() => c.query('SELECT * FROM public.admin_finance_report($1,$1)', [today]), denied);
    });
  }
  await as(viewer, async (c) => {
    await c.query('SELECT * FROM public.admin_finance_report($1,$1)', [today]);
    await assert.rejects(() => c.query("SELECT public.admin_finance_log_export('daily',$1,$1,1)", [today]), denied);
  });
  ok('finance reports: finance.read for owner/finance/viewer, support and members denied, export needs finance.export');

  await as(finance, async (c) => {
    await assert.rejects(() => c.query("SELECT * FROM public.admin_finance_report('2026-01-10','2026-01-01')"), invalid);
    await assert.rejects(() => c.query("SELECT * FROM public.admin_finance_report($1,$1,'week')", [today]), invalid);
    await assert.rejects(() => c.query("SELECT * FROM public.admin_finance_report('2020-01-01',$1,'day')", [today]), invalid);
    await assert.rejects(() => c.query("SELECT * FROM public.admin_finance_report($1, ($1::date + 1))", [today]), invalid);
  });
  ok('report range: from <= to, not in the future, max 366 days per day report');

  // Other suites (operations / security wrappers) may already have written money today.
  // Every total below is checked as the change caused by this suite's synthetic rows.
  const dayTotals = async (c) => {
    const rows = (await c.query("SELECT * FROM public.admin_finance_report($1,$1,'day')", [today])).rows;
    return rows.at(-1) ?? {};
  };
  let baseDay; let baseSummary;
  await as(finance, async (c) => {
    baseDay = await dayTotals(c);
    baseSummary = (await c.query('SELECT public.admin_finance_summary($1,$1) s', [today])).rows[0].s;
  });
  const fromBase = (row, k) => Number(row[k] ?? 0) - Number(baseDay[k] ?? 0);

  // Synthetic live-shaped money, written the way the live functions write it.
  const id = () => crypto.randomUUID();
  const call = id(); const paidReq = id(); const rejectedReq = id(); const credit = id(); const gift = id(); const deposit = id();
  await client.query("INSERT INTO public.cash_rates VALUES ('audio',500,250) ON CONFLICT DO NOTHING");
  await client.query(`INSERT INTO public.cash_dispatches(id,caller_id,media,customer_paisa,listener_paisa,listener_id,state,expires_at,
      caller_ready,listener_ready,paid_seconds,closed_at) VALUES($1,$2,'audio',500,250,$3,'closed',now(),true,true,90,now())`, [call, guest, listener]);
  const ledger = [
    [guest, 'deposit', 500000, deposit], [guest, 'charge', -1000, call], [listener, 'earning', 375, call], [null, 'platform', 625, call],
    [guest, 'adjustment', 300, credit], [listener, 'bonus', 200, gift],
    [listener, 'withdrawal', -20000, paidReq], [listener, 'withdrawal', -10000, rejectedReq], [listener, 'refund', 10000, rejectedReq],
  ];
  for (const [user, kind, paisa, source] of ledger) {
    await client.query("INSERT INTO public.cash_ledger(user_id,kind,paisa,source,note,created_at) VALUES($1,$2,$3,$4,'synthetic',now())",
      [user, kind, paisa, source]);
  }
  await client.query(`INSERT INTO public.cash_requests(id,user_id,kind,paisa,status,method,account,ref,due_on,reviewed_by,reviewed_at,created_at)
    VALUES ($1,$3,'withdrawal',20000,'paid','bkash','01700000000','TRXPAID1',current_date,$4,now(),now()),
           ($2,$3,'withdrawal',10000,'rejected','bkash','01700000000',null,current_date,$4,now(),now())`, [paidReq, rejectedReq, listener, finance]);
  await client.query('INSERT INTO public.cash_wallets(user_id,balance_paisa) VALUES($1,499300),($2,-19425 + 20000) ON CONFLICT (user_id) DO UPDATE SET balance_paisa=excluded.balance_paisa', [guest, listener]);

  const ledgerBefore = (await client.query('SELECT count(*)::int n, sum(paisa)::bigint s FROM public.cash_ledger')).rows[0];
  await as(finance, async (c) => {
    const days = (await c.query("SELECT * FROM public.admin_finance_report($1,$2,'day')", [monthStart, today])).rows;
    assert.equal(days.length, Number(today.slice(8)));
    const d = days.at(-1);
    assert.equal(d.period.toISOString?.().slice(0, 10) ?? d.period, today);
    const n = (k) => fromBase(d, k);
    assert.deepEqual(
      { spend: n('guest_spend_paisa'), refund: n('guest_refund_paisa'), earn: n('listener_earning_paisa'), platform: n('platform_paisa'),
        gift: n('listener_gift_paisa'), credit: n('admin_credit_paisa'), topup: n('topup_paisa'), requested: n('payout_requested_paisa'),
        paid: n('payout_paid_paisa'), returned: n('payout_returned_paisa'), minutes: n('paid_minutes') },
      { spend: 1000, refund: 0, earn: 375, platform: 625, gift: 200, credit: 300, topup: 500000, requested: 30000,
        paid: 20000, returned: 10000, minutes: 2 });
    const months = (await c.query("SELECT * FROM public.admin_finance_report($1,$1,'month')", [today])).rows;
    assert.equal(months.length, 1);
    assert.equal(Number(months[0].guest_spend_paisa), 1000);
  });
  ok('daily and monthly report: Guest spend, refund vs returned payout, earning, platform share, gift, credit, payouts by Dhaka day');

  await as(finance, async (c) => {
    const s = (await c.query('SELECT public.admin_finance_summary($1,$1) s', [today])).rows[0].s;
    assert.equal(s.profit.share_bps, 2000);
    assert.equal(s.profit.contribution_paisa, 1000 - 0 - 375 - 0);
    assert.equal(s.profit.reward_limit_paisa, 125);
    assert.equal(s.profit.within_limit, true);
    assert.equal(s.profit.net_result_paisa - baseSummary.profit.net_result_paisa, 625 - 200 - 300);
    assert.equal(s.open.payout_pending_paisa - baseSummary.open.payout_pending_paisa, 0);
    assert.equal(s.open.guest_wallets_paisa - baseSummary.open.guest_wallets_paisa, 499300);
    const rows = (await c.query('SELECT * FROM public.admin_finance_settlement($1,$1)', [today])).rows;
    const mine = rows.find((r) => r.listener_id === listener);
    assert.deepEqual(
      [mine.earning_paisa, mine.gift_paisa, mine.payout_requested_paisa, mine.payout_paid_paisa, mine.balance_paisa].map(Number),
      [375, 200, 30000, 20000, 575]);
    assert.equal(mine.kyc_verified, false);
    assert.ok(!rows.some((r) => r.listener_id === guest));
  });
  ok('summary 20% view (contribution, limit, net) and per-Listener settlement with KYC flag');

  // Booking backend tables (supabase/sandbox/migrations/20261216010000_booking_backend.sql), written as the backend writes them.
  const bookingId = id(); const penalty = id(); const due = id();
  const slot = (await client.query(`INSERT INTO booking.slots(listener_id,starts_at,ends_at,max_minutes,mode)
    VALUES($1, now() - interval '2 hours', now() - interval '1 hour', 30, 'audio') RETURNING id`, [listener])).rows[0].id;
  await client.query(`INSERT INTO booking.bookings(id,slot_id,guest_id,listener_id,media,starts_at,ends_at,customer_paisa,listener_paisa,reserved_paisa,status)
    VALUES($1,$2,$3,$4,'audio', now() - interval '2 hours', now() - interval '100 minutes', 100, 50, 2000, 'listener_no_show')`,
  [bookingId, slot, guest, listener]);
  await client.query(`INSERT INTO booking.settlements(booking_id,listener_id,guest_id,outcome,connected_seconds,listener_late_seconds,
      refunded_early_end_seconds,chargeable_seconds,guest_charge_paisa,guest_refund_paisa,listener_earning_paisa,listener_penalty_paisa,
      platform_paisa,listener_ended_early,penalty_debit_paisa,penalty_due_paisa,due_recovered_paisa,technical_refund_paisa,review,settled_at)
    VALUES($1,$2,$3,'listener_no_show',0,0,0,0,2000,2000,0,200,200,false,100,100,0,0,'confirmed',now())`, [bookingId, listener, guest]);
  await client.query(`INSERT INTO booking.dues(id,listener_id,booking_id,original_paisa,remaining_paisa,status)
    VALUES($1,$2,$3,100,60,'open')`, [due, listener, bookingId]);
  await client.query(`INSERT INTO booking.due_recoveries(due_id,listener_id,paisa,origin,origin_ref,ledger_source,returned)
    VALUES($1,$2,40,'instant','synthetic',$3,false)`, [due, listener, id()]);
  await client.query(`INSERT INTO booking.money_events(source,booking_id,purpose,user_id,ledger_kind,paisa)
    VALUES($1,$2,'penalty',$3,'adjustment',-100),($1,$2,'penalty',null,'platform',100)`, [penalty, bookingId, listener]);
  await client.query("INSERT INTO public.cash_ledger(user_id,kind,paisa,source,note,created_at) VALUES($1,'adjustment',-100,$2,'বুকিং penalty',now()),(null,'platform',100,$2,'বুকিং penalty',now())", [listener, penalty]);
  await as(finance, async (c) => {
    const d = (await c.query("SELECT * FROM public.admin_finance_report($1,$1,'day')", [today])).rows[0];
    assert.deepEqual(['penalty_paisa', 'due_created_paisa', 'due_recovered_paisa', 'admin_credit_paisa', 'platform_paisa'].map((k) => fromBase(d, k)),
      [200, 100, 40, 300, 725]);
    const s = (await c.query('SELECT public.admin_finance_summary($1,$1) s', [today])).rows[0].s;
    assert.equal(s.open.due_open_paisa - (baseSummary.open.due_open_paisa ?? 0), 60);
    assert.equal(s.sources.booking, true);
    const mine = (await c.query('SELECT * FROM public.admin_finance_settlement($1,$1)', [today])).rows.find((r) => r.listener_id === listener);
    assert.deepEqual([mine.booking_adjustment_paisa, mine.due_open_paisa].map(Number), [-100, 60]);
  });
  ok('booking penalty, due created/recovered and open due are reported; booking adjustments are not counted as admin credit');

  await as(finance, async (c) => {
    await assert.rejects(() => c.query("SELECT public.admin_finance_log_export('everything',$1,$1,1)", [today]), invalid);
    await c.query("SELECT public.admin_finance_log_export('daily',$1,$2,31)", [monthStart, today]);
  });
  const exportAudit = (await client.query("SELECT * FROM admin_core.audit_log WHERE action='finance.export'")).rows;
  assert.equal(exportAudit.length, 1);
  assert.equal(exportAudit[0].actor_id, finance);
  assert.equal(exportAudit[0].after_value.rows, 31);
  ok('CSV export is audit logged with actor, report and range');

  const ledgerAfter = (await client.query('SELECT count(*)::int n, sum(paisa)::bigint s FROM public.cash_ledger')).rows[0];
  assert.equal(ledgerAfter.n, ledgerBefore.n + 2);
  const writers = (await client.query(`SELECT count(*)::int n FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE p.proname LIKE 'admin_finance%' AND pg_get_functiondef(p.oid) ~* '(insert|update|delete)[[:space:]]+(into|from)?[[:space:]]*public\\.'`)).rows[0].n;
  assert.equal(writers, 0);
  ok('finance functions never write live tables');

  return checks;
}

/** With the V3 growth schema loaded: rewards split from the monthly gift and counted against the 20% limit. */
export async function runFinanceGrowthTests(client) {
  const { pass, account, as } = helpers(client);
  const { finance } = accounts;
  const listener = await account('b');
  const today = (await client.query("SELECT (now() AT TIME ZONE 'Asia/Dhaka')::date::text d")).rows[0].d;
  const before = await as(finance, async (c) => (await c.query('SELECT public.admin_finance_summary($1,$1) s', [today])).rows[0].s);
  const reward = (await client.query(`INSERT INTO growth.reward_ledger(listener_id,source_kind,source_id,amount_paisa,status,hold_until,released_at)
    VALUES($1,'task',gen_random_uuid(),150,'released',now(),now()) RETURNING id`, [listener])).rows[0].id;
  await client.query(`INSERT INTO growth.reward_ledger(listener_id,source_kind,source_id,amount_paisa,status,hold_until)
    VALUES($1,'referral',gen_random_uuid(),70,'held',now() + interval '7 days')`, [listener]);
  await client.query("INSERT INTO public.cash_ledger(user_id,kind,paisa,source,note,created_at) VALUES($1,'bonus',150,$2,'reward',now())", [listener, reward]);
  await as(finance, async (c) => {
    const s = (await c.query('SELECT public.admin_finance_summary($1,$1) s', [today])).rows[0].s;
    assert.equal(s.sources.rewards, true);
    assert.equal(s.totals.reward_released - before.totals.reward_released, 150);
    assert.equal(s.totals.gift, before.totals.gift);
    assert.equal(s.profit.reward_cost_paisa - before.profit.reward_cost_paisa, 220);
    assert.equal(s.open.reward_held_paisa - before.open.reward_held_paisa, 70);
    assert.equal(s.profit.within_limit, s.profit.reward_cost_paisa <= s.profit.reward_limit_paisa);
  });
  pass('finance: V3 rewards are split from the monthly gift and counted against the 20% limit');
  return 1;
}
