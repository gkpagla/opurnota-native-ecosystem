// Journey 6: Admin roles (RBAC) and the audit log, as staff use the admin panel day to day.
// Owner assigns roles; each role sees only its permissions; sensitive changes need a reason and land in an
// append-only audit log; live admin actions (rate, suspension, wallet adjustment) still work through live RPCs.
import assert from 'node:assert/strict';

export default async function rbacAudit(w) {
  const { client, rows, one, as, account, wallet, rate, code, msg } = w;
  const t = w.counter('rbac');
  const owner = await account('admin', { nickname: 'Synthetic owner' });
  const finance = await account('admin', { nickname: 'Synthetic finance' });
  const support = await account('admin', { nickname: 'Synthetic support' });
  const guest = await account('a', { balance: 2_000 });
  const listener = await account('b', { online: true });
  const perms = (id, aal) => as(id, (c) => c.query('SELECT public.admin_permissions() p').then((r) => r.rows[0].p), { aal });
  const auditRows = async (action) => rows('SELECT actor_id, action, target_id, reason, before_value, after_value, source FROM admin_core.audit_log WHERE action=$1 ORDER BY id', [action]);

  assert.ok((await perms(owner)).includes('staff.manage'));
  assert.deepEqual(await perms(owner, 'aal1'), []);
  t.check('admin with MFA has full access until roles are assigned; without MFA has none');

  await as(guest, (c) => assert.rejects(() => c.query("SELECT public.admin_set_staff_roles($1,ARRAY['owner'],'guest tries')", [guest]), code('42501')));
  t.check('a Guest cannot give itself admin roles');
  await as(owner, (c) => assert.rejects(() => c.query("SELECT public.admin_set_staff_roles($1,ARRAY['finance'],' ')", [finance]), code('22023')));
  t.check('assigning roles needs a reason');
  await as(owner, async (c) => {
    await c.query("SELECT public.admin_set_staff_roles($1,ARRAY['owner'],'e2e owner keeps owner')", [owner]);
    await c.query("SELECT public.admin_set_staff_roles($1,ARRAY['finance'],'e2e finance desk')", [finance]);
    await c.query("SELECT public.admin_set_staff_roles($1,ARRAY['support'],'e2e support desk')", [support]);
    await assert.rejects(() => c.query("SELECT public.admin_set_staff_roles($1,ARRAY['viewer'],'e2e demote self')", [owner]), msg('You cannot remove your own owner role'));
  });
  const roleAudit = await auditRows('staff.roles_set');
  assert.ok(roleAudit.some((r) => r.target_id === finance && r.after_value[0] === 'finance' && r.reason === 'e2e finance desk' && r.actor_id === owner));
  t.check('Owner assigns finance and support roles; each change is audited with before/after and reason; owner cannot demote self');

  const financePerms = await perms(finance);
  assert.ok(financePerms.includes('rates.manage') && financePerms.includes('audit.read'));
  assert.ok(!financePerms.includes('settings.manage') && !financePerms.includes('staff.manage'));
  await as(finance, (c) => assert.rejects(() => c.query(`SELECT public.admin_set_app_setting('maintenance','{"enabled":true,"roles":["a"],"message":"x"}','finance tries')`), code('42501')));
  t.check('finance can manage rates and read audit, but cannot switch maintenance or manage staff');
  const supportPerms = await perms(support);
  // Support is read-only. Later admin PRs add more *.read permissions (e.g. bookings.read), so check the shape, not the exact list.
  assert.ok(supportPerms.includes('users.read') && supportPerms.includes('rates.read'));
  assert.deepEqual(supportPerms.filter((p) => !p.endsWith('.read') && p !== 'support.manage'), [], `support has only read permissions: ${supportPerms}`);
  assert.ok(!supportPerms.includes('audit.read'));
  await as(support, (c) => assert.rejects(() => c.query('SELECT * FROM public.admin_audit_log()'), code('42501')));
  t.check('support is read-only (users, rates); audit log is hidden from support');

  // Live rate change through the live RPC, then the panel writes the client audit entry.
  const audio = await rate('audio');
  await as(finance, async (c) => {
    await c.query("SELECT public.admin_set_rate_checked('customer','audio',$1,'e2e rate review')", [audio.customer_paisa + 100]);
    await c.query("SELECT public.admin_record_audit('rate.customer_set','cash_rate','audio','e2e rate review',$1,$2)", [{ paisa: audio.customer_paisa }, { paisa: audio.customer_paisa + 100 }]);
    await assert.rejects(() => c.query("SELECT public.admin_record_audit('wallet.drain','cash_wallet','x','nope',NULL,NULL)"), code('22023'));
  });
  assert.equal((await rate('audio')).customer_paisa, audio.customer_paisa + 100);
  const g = await account('a', { balance: 5_000 });
  await w.useFreeAllowance(g);
  await as(g, (c) => assert.rejects(() => c.query("SELECT public.cash_start_call('audio',$1)", [audio.customer_paisa]), msg('Call rate changed')));
  t.check('Admin rate change applies to the next session (app showing the old rate is refused) and is audited; unknown audit actions refused');
  await as(finance, async (c) => {
    await c.query("SELECT public.admin_set_rate_checked('customer','audio',$1,'e2e rate restored')", [audio.customer_paisa]);
    await c.query("SELECT public.admin_record_audit('rate.customer_set','cash_rate','audio','e2e rate restored',$1,$2)", [{ paisa: audio.customer_paisa + 100 }, { paisa: audio.customer_paisa }]);
  });
  await as(finance, (c) => assert.rejects(() => c.query("SELECT public.admin_set_rate_checked('customer','audio',$1,'e2e too low')", [audio.listener_paisa - 1]), msg('Rate must cover listener payment')));
  t.check('a Guest rate below the Listener rate is refused');

  // Suspension blocks calls, booking and V3 actions; un-suspend restores.
  await as(owner, (c) => assert.rejects(() => c.query('SELECT public.admin_set_suspended_checked($1,true,NULL)', [guest]), code('22023')));
  await as(owner, async (c) => {
    await c.query("SELECT public.admin_set_suspended_checked($1,true,'e2e harassment report verified')", [guest]);
    await c.query("SELECT public.admin_record_audit('account.suspend','profile',$1,'e2e harassment report verified',NULL,NULL)", [guest]);
  });
  await w.useFreeAllowance(guest);
  await as(guest, (c) => assert.rejects(() => c.query("SELECT public.cash_start_call('audio',$1)", [audio.customer_paisa]), code('42501')));
  await as(guest, (c) => assert.rejects(() => c.query('SELECT * FROM public.v3_feature_flags()'), msg('account_blocked')));
  t.check('suspension needs a reason and stops the Guest from calling and using the app API');
  await as(owner, (c) => c.query("SELECT public.admin_set_suspended_checked($1,false,'e2e appeal accepted')", [guest]));
  assert.ok((await as(guest, (c) => c.query("SELECT public.cash_start_call('audio',$1) id", [audio.customer_paisa]))).rows[0].id);
  await client.query("UPDATE public.cash_dispatches SET state='closed', closed_at=now() WHERE caller_id=$1 AND state='ringing'", [guest]);
  t.check('lifting the suspension lets the Guest call again');

  // Wallet adjustment (admin_wallet_credit = wallet.adjust + reason + live admin_adjust_cash + audit): idempotent by request id.
  const adj = w.uuid();
  const before = await wallet(guest);
  await as(owner, async (c) => {
    await c.query("SELECT public.admin_wallet_credit($1,$2,700,'e2e refund for dropped session')", [adj, guest]);
    await c.query("SELECT public.admin_wallet_credit($1,$2,700,'e2e refund for dropped session')", [adj, guest]);
  });
  assert.equal(await wallet(guest), before + 700);
  t.check('Admin wallet adjustment adds money once even if submitted twice');
  await as(owner, (c) => assert.rejects(() => c.query("SELECT public.admin_wallet_credit($1,$2,100,'')", [w.uuid(), guest]), msg('Reason required')));
  t.check('a wallet adjustment without a reason is refused (plan: "Wallet adjustment with reason")');


  // Append-only audit log and the merged reader.
  await assert.rejects(() => client.query("UPDATE admin_core.audit_log SET reason='edited'"), msg('Audit log is append-only'));
  await assert.rejects(() => client.query('DELETE FROM admin_core.audit_log'), msg('Audit log is append-only'));
  await assert.rejects(() => client.query('TRUNCATE admin_core.audit_log'), msg('Audit log is append-only'));
  await assert.rejects(() => client.query("UPDATE growth.audit_log SET reason='edited'"), msg('growth.audit_log is append-only'));
  t.check('both audit logs refuse edit, delete and truncate, even for the database owner');

  const page1 = (await as(finance, (c) => c.query('SELECT * FROM public.admin_audit_log(NULL,NULL,5)'))).rows;
  assert.equal(page1.length, 5);
  for (let i = 1; i < page1.length; i += 1) assert.ok(page1[i - 1].created_at >= page1[i].created_at);
  const last = page1.at(-1);
  const page2 = (await as(finance, (c) => c.query('SELECT * FROM public.admin_audit_log($1,$2,5)', [last.created_at, last.cursor_key]))).rows;
  assert.ok(page2.length > 0 && page2.every((r) => !page1.some((p) => p.cursor_key === r.cursor_key)));
  const all = (await as(finance, (c) => c.query('SELECT source, target_type FROM public.admin_audit_log(NULL,NULL,200)'))).rows;
  const sources = new Set(all.map((r) => r.source));
  assert.ok(sources.has('rpc') && sources.has('client'));
  // V3 entries: target_type 'growth' (single log, V3 006) or source 'growth' (separate growth log, before 006).
  assert.ok(all.some((r) => r.target_type === 'growth' || r.source === 'growth'), 'V3 entries visible in the admin audit reader');
  t.check('audit reader pages newest-first without repeats and merges admin, panel and V3 entries');
  // Back to "no roles assigned" so later journeys' admins keep the default full access.
  await client.query('DELETE FROM admin_core.staff_roles');
  void listener; void one;
  return t.count;
}
