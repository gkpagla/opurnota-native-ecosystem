import assert from 'node:assert/strict';
import crypto from 'node:crypto';

// Tests for 003 (reward balance, referrals, consent timing) and 004 (Break dispatch filter).
// Runs after the live parity suites and the V3 growth tests, as real `authenticated` users.
export async function runV3MoneyTests(client) {
  let checks = 0;
  let phone = 500;
  const passed = () => { checks += 1; };
  const msg = m => e => String(e.message).startsWith(m);
  const code = c => e => e.code === c;
  const rows = async (c, sql, params = []) => (await c.query(sql, params)).rows;
  async function account(role, balance = 0) {
    const id = crypto.randomUUID();
    await client.query('INSERT INTO auth.users(id) VALUES($1)', [id]);
    await client.query('INSERT INTO public.profiles(id,nickname,phone,role,is_verified) VALUES($1,$2,$3,$4,true)',
      [id, `Synthetic V3 money ${role}`, `019${String(phone++).padStart(8, '0')}`, role]);
    await client.query('INSERT INTO public.cash_wallets(user_id) VALUES($1)', [id]);
    if (role === 'b') await client.query('INSERT INTO public.presence(user_id,is_online,accepts_audio,accepts_video) VALUES($1,true,true,true)', [id]);
    if (balance) await client.query("SELECT support_private.cash_post($1,'adjustment',$2,$3,'synthetic funding')", [id, balance, crypto.randomUUID()]);
    return id;
  }
  async function as(id, fn) {
    await client.query("SELECT set_config('request.jwt.claims',$1,false)", [JSON.stringify({ sub: id, role: 'authenticated', aal: 'aal2' })]);
    await client.query('SET ROLE authenticated');
    try { return await fn(client); } finally { await client.query('RESET ROLE'); }
  }
  const wallet = async id => Number((await rows(client, 'SELECT balance_paisa FROM public.cash_wallets WHERE user_id=$1', [id]))[0].balance_paisa);
  const flag = (key, enabled) => client.query('UPDATE growth.feature_flags SET locked_off=false, kill_switch=false, enabled=$2 WHERE key=$1', [key, enabled]);

  // Earlier suites leave listeners online; take them offline so dispatch tests are deterministic.
  await client.query('UPDATE public.presence SET is_online=false');
  const admin = await account('admin');
  const listener = await account('b');
  const other = await account('b');
  const guest = await account('a', 100000);
  const guest2 = await account('a', 100000);
  const rate = (await rows(client, "SELECT * FROM public.cash_rates WHERE media='audio'"))[0];
  await client.query("INSERT INTO public.daily_free_usage(user_id,usage_date,used_seconds) VALUES($1,(now() AT TIME ZONE 'Asia/Dhaka')::date,60),($2,(now() AT TIME ZONE 'Asia/Dhaka')::date,60)", [guest, guest2]);

  // --- D3 Break --------------------------------------------------------------------------
  await client.query('UPDATE public.presence SET is_online=false WHERE user_id=$1', [other]);
  await as(guest, c => assert.rejects(() => c.query('SELECT public.v3_set_break(true)'), msg('listener_only'))); passed();
  await as(listener, c => assert.rejects(() => c.query('SELECT public.v3_set_break(true,0)'), msg('break_minutes_1_to_240'))); passed();
  await as(listener, c => c.query('SELECT public.v3_set_break(true,30)'));
  assert.equal((await as(listener, c => rows(c, 'SELECT * FROM public.v3_my_break()')))[0].on_break, true); passed();
  assert.deepEqual(await as(guest, c => rows(c, 'SELECT x FROM public.v3_listeners_on_break($1) x', [[listener, other]])), [{ x: listener }]); passed();
  await as(guest, c => assert.rejects(() => c.query("SELECT public.cash_start_call('audio',$1)", [rate.customer_paisa]), msg('No listener available'))); passed();
  assert.equal((await rows(client, 'SELECT is_online FROM public.presence WHERE user_id=$1', [listener]))[0].is_online, true, 'heartbeat state untouched by Break'); passed();
  await as(listener, c => c.query('SELECT public.v3_set_break(false)'));
  const dispatch = (await as(guest, c => rows(c, "SELECT public.cash_start_call('audio',$1) id", [rate.customer_paisa])))[0].id;
  assert.ok(dispatch); passed();
  assert.equal((await as(listener, c => rows(c, 'SELECT * FROM public.cash_incoming()'))).length, 1); passed();
  await as(listener, c => c.query('SELECT public.v3_set_break(true)'));
  assert.equal((await as(listener, c => rows(c, 'SELECT * FROM public.cash_incoming()'))).length, 0, 'ringing offer hidden during Break'); passed();
  await as(guest, c => c.query('SELECT public.cash_end_call($1,false)', [dispatch]));
  await client.query("UPDATE growth.listener_breaks SET until=now()-interval '1 second', started_at=now()-interval '1 hour' WHERE listener_id=$1", [listener]);
  assert.equal((await as(listener, c => rows(c, 'SELECT * FROM public.v3_my_break()')))[0].on_break, false, 'timed Break ends by itself'); passed();

  // --- D10 consent timing --------------------------------------------------------------------
  assert.deepEqual(await as(guest2, c => rows(c, 'SELECT * FROM public.v3_consent_required()')), [], 'gate off'); passed();
  await client.query("UPDATE growth.feature_flags SET enabled=true WHERE key='policy.consent_gate'");
  await client.query("UPDATE growth.policy_documents SET published_at=now()-interval '2 days' WHERE doc='community'");
  assert.deepEqual(await as(guest2, c => rows(c, 'SELECT doc FROM public.v3_consent_required()')), [], 'notice period: 7 days'); passed();
  await client.query("UPDATE growth.policy_documents SET published_at=now()-interval '8 days' WHERE doc IN ('community','terms') AND published_at IS NOT NULL");
  assert.deepEqual((await as(guest2, c => rows(c, 'SELECT doc FROM public.v3_consent_required()'))).map(r => r.doc), ['community', 'terms']); passed();
  await as(guest2, async c => { await c.query("SELECT public.v3_accept_policy('community',1,true)"); const t = (await rows(c, "SELECT version FROM public.v3_current_policies() WHERE doc='terms'"))[0].version; await c.query("SELECT public.v3_accept_policy('terms',$1,true)", [t]); });
  assert.deepEqual(await as(guest2, c => rows(c, 'SELECT doc FROM public.v3_consent_required()')), []); passed();

  // --- Settings ------------------------------------------------------------------------------
  await as(listener, c => assert.rejects(() => c.query("SELECT public.v3_admin_set_reward_settings(1,NULL,NULL,NULL,'not admin')"), msg('admin_required'))); passed();
  await as(admin, c => assert.rejects(() => c.query("SELECT public.v3_admin_set_reward_settings(91,NULL,NULL,NULL,'too long hold')"), code('23514'))); passed();
  await as(admin, c => c.query("SELECT public.v3_admin_set_reward_settings(7,30,10,2000,'owner decisions D1 D5')"));
  const st = (await as(admin, c => rows(c, 'SELECT * FROM public.v3_admin_reward_settings()')))[0];
  assert.deepEqual([st.hold_days, st.referral_window_days, st.direct_expense_per_minute_paisa, st.referral_share_bps], [7, 30, 10, 2000]); passed();

  // --- D6 + D1 cash task -----------------------------------------------------------------------
  const task = (await as(admin, c => rows(c,
    "SELECT public.v3_admin_save_task(NULL,'creative_content','পোস্টার','অনুমোদিত প্রচারণা পোস্টার জমা দিন।','manual','link','badge',NULL,NULL,NULL,true,true,true,'cash task') id")))[0].id;
  await as(admin, c => assert.rejects(() => c.query("SELECT public.v3_admin_set_task_reward($1,'cash',0,'zero is invalid')", [task]), code('23514'))); passed();
  await as(admin, c => c.query("SELECT public.v3_admin_set_task_reward($1,'cash',5000,'fixed reward D6')", [task]));
  await as(listener, c => assert.rejects(() => c.query('SELECT public.v3_start_task($1)', [task]), msg('feature_off:opportunity.cash_rewards_enabled'), 'locked money flag blocks cash tasks')); passed();
  await flag('opportunity.cash_rewards_enabled', true);
  const part = (await as(listener, c => rows(c, 'SELECT public.v3_start_task($1) id', [task])))[0].id;
  await as(admin, c => c.query("SELECT public.v3_admin_set_task_reward($1,'cash',9000,'raise for new takers')", [task]));
  assert.equal((await rows(client, 'SELECT locked_reward_paisa FROM growth.task_participations WHERE id=$1', [part]))[0].locked_reward_paisa, 5000, 'amount locked at accept'); passed();
  await as(listener, c => c.query("SELECT public.v3_submit_task($1,'https://example.invalid/poster',true)", [task]));
  await as(admin, c => c.query("SELECT public.v3_admin_review_task($1,true,'poster approved')", [part]));
  const reward = (await rows(client, "SELECT * FROM growth.reward_ledger WHERE source_kind='task' AND source_id=$1", [part]))[0];
  assert.equal(Number(reward.amount_paisa), 5000); assert.equal(reward.status, 'held'); passed();
  const before = await wallet(listener);
  assert.equal(await as(admin, c => rows(c, "SELECT public.v3_admin_release_due_rewards('daily release') n")).then(r => r[0].n), 0, 'hold not over'); passed();
  const mine = (await as(listener, c => rows(c, 'SELECT * FROM public.v3_my_rewards()')))[0];
  assert.equal(Number(mine.held_paisa), 5000); assert.equal(Number(mine.released_paisa), 0); passed();
  await client.query("UPDATE growth.reward_ledger SET hold_until=now()-interval '1 second' WHERE id=$1", [reward.id]);
  assert.equal(await as(admin, c => rows(c, "SELECT public.v3_admin_release_due_rewards('daily release') n")).then(r => r[0].n), 1); passed();
  assert.equal(await wallet(listener), before + 5000); passed();
  assert.equal((await rows(client, "SELECT count(*)::int n FROM public.cash_ledger WHERE kind='bonus' AND source=$1", [reward.id]))[0].n, 1); passed();
  assert.equal(await as(admin, c => rows(c, "SELECT public.v3_admin_release_due_rewards('run again') n")).then(r => r[0].n), 0); passed();
  assert.equal(await wallet(listener), before + 5000, 'transferred exactly once'); passed();
  await as(admin, c => assert.rejects(() => c.query("SELECT public.v3_admin_reverse_reward($1,'too late')", [reward.id]), msg('not_held'))); passed();
  await assert.rejects(() => client.query("SELECT support_private.cash_post($1,'bonus',5000,$2,'replay')", [listener, reward.id]), code('23505'), 'live unique(kind,source) blocks a second transfer'); passed();

  // Reversal while held
  const task2 = (await as(admin, c => rows(c,
    "SELECT public.v3_admin_save_task(NULL,'personal_growth','প্রশিক্ষণ','নিরাপত্তা কুইজ সম্পন্ন করুন।','manual','none','badge',NULL,NULL,NULL,false,false,true,'cash task 2') id")))[0].id;
  await as(admin, c => c.query("SELECT public.v3_admin_set_task_reward($1,'cash',2000,'training reward')", [task2]));
  const part2 = (await as(listener, c => rows(c, 'SELECT public.v3_start_task($1) id', [task2])))[0].id;
  await as(listener, c => c.query('SELECT public.v3_submit_task($1,NULL)', [task2]));
  await as(admin, c => c.query("SELECT public.v3_admin_review_task($1,true,'quiz passed')", [part2]));
  const r2 = (await rows(client, "SELECT id FROM growth.reward_ledger WHERE source_id=$1", [part2]))[0].id;
  await as(admin, c => c.query("SELECT public.v3_admin_reverse_reward($1,'fraud found during hold')", [r2]));
  await client.query("UPDATE growth.reward_ledger SET hold_until=now()-interval '1 second' WHERE id=$1", [r2]);
  assert.equal(await as(admin, c => rows(c, "SELECT public.v3_admin_release_due_rewards('daily release') n")).then(r => r[0].n), 0, 'reversed reward never released'); passed();

  // --- D5 + D7 + D11 referral ------------------------------------------------------------------
  await client.query("UPDATE growth.feature_flags SET locked_off=true, enabled=false WHERE key='opportunity.referral_rewards_enabled'");
  await as(listener, c => assert.rejects(() => c.query('SELECT public.v3_my_referral_code()'), msg('feature_off:opportunity.referral_rewards_enabled'))); passed();
  await flag('opportunity.referral_rewards_enabled', true);
  const refCode = (await as(listener, c => rows(c, 'SELECT public.v3_my_referral_code() code')))[0].code;
  assert.match(refCode, /^[A-Z0-9]{8}$/); passed();
  assert.equal((await as(listener, c => rows(c, 'SELECT public.v3_my_referral_code() code')))[0].code, refCode, 'stable code'); passed();
  const referred = await account('a', 100000);
  const late = await account('a', 100000);
  const empty = await account('a', 100000);
  await as(other, c => assert.rejects(() => c.query('SELECT public.v3_claim_referral($1)', [refCode]), msg('guest_only'))); passed();
  await as(referred, c => assert.rejects(() => c.query("SELECT public.v3_claim_referral('ZZZZZZZZ')"), msg('unknown_code'))); passed();
  await as(referred, c => c.query('SELECT public.v3_claim_referral($1)', [refCode.toLowerCase()]));
  await as(referred, c => assert.rejects(() => c.query('SELECT public.v3_claim_referral($1)', [refCode]), msg('already_referred'))); passed();
  await client.query("UPDATE public.profiles SET created_at=now()-interval '31 days' WHERE id=$1", [late]);
  await as(late, c => assert.rejects(() => c.query('SELECT public.v3_claim_referral($1)', [refCode]), msg('referral_window_over'))); passed();
  await as(empty, c => c.query('SELECT public.v3_claim_referral($1)', [refCode]));

  // Move the attribution 31 days back so the window is over, then place sessions inside it.
  await client.query("UPDATE growth.referral_attributions SET registered_at=now()-interval '31 days' WHERE referred_guest_id IN ($1,$2)", [referred, empty]);
  async function session(caller, lst, seconds, endAgo) {
    const call = (await rows(client, 'INSERT INTO public.calls(caller_id,listener_id) VALUES($1,$2) RETURNING id', [caller, lst]))[0].id;
    const end = new Date(Date.now() - endAgo * 86400000);
    const start = new Date(end.getTime() - seconds * 1000);
    const d = (await rows(client, "INSERT INTO public.cash_dispatches(caller_id,listener_id,call_id,media,customer_paisa,listener_paisa,state,media_at,stop_at,free_seconds) VALUES($1,$2,$3,'audio',$4,$5,'connected',$6,$7,0) RETURNING id",
      [caller, lst, call, rate.customer_paisa, rate.listener_paisa, start, end]))[0].id;
    await client.query('SELECT support_private.cash_close($1,$2)', [d, end]);
    return d;
  }
  await session(referred, other, 120, 20);      // qualifies
  await session(referred, listener, 300, 15);   // with the referrer: excluded (D7)
  await session(referred, other, 60, 0);        // after the window: excluded (D5)
  const usage = 2 * rate.customer_paisa;
  const earning = Math.floor((120 * rate.listener_paisa + 30) / 60);
  const expense = 2 * 10;
  const expected = Math.floor(Math.max(0, usage - earning - expense) * 2000 / 10000);
  const preview = (await as(admin, c => rows(c, 'SELECT * FROM public.v3_admin_referral_preview($1)', [referred])))[0];
  assert.deepEqual([Number(preview.usage_paisa), Number(preview.listener_paisa), Number(preview.expense_paisa), Number(preview.refund_paisa), Number(preview.reward_paisa)],
    [usage, earning, expense, 0, expected]); passed();
  assert.ok(expected > 0, 'fixture rates give a positive reward'); passed();
  const settled = (await as(admin, c => rows(c, "SELECT public.v3_admin_settle_referral($1,'30-day window over') n", [referred])))[0].n;
  assert.equal(Number(settled), expected); passed();
  await as(admin, c => assert.rejects(() => c.query("SELECT public.v3_admin_settle_referral($1,'settle twice')", [referred]), msg('already_settled'))); passed();
  assert.equal(Number((await as(admin, c => rows(c, "SELECT public.v3_admin_settle_referral($1,'no paid usage') n", [empty])))[0].n), 0); passed();
  assert.equal((await rows(client, "SELECT count(*)::int n FROM growth.reward_ledger WHERE source_kind='referral' AND source_id=$1", [empty]))[0].n, 0, 'no reward without positive contribution'); passed();
  const fresh = await account('a');
  await as(fresh, c => c.query('SELECT public.v3_claim_referral($1)', [refCode]));
  await as(admin, c => assert.rejects(() => c.query("SELECT public.v3_admin_settle_referral($1,'too early')", [fresh]), msg('window_not_over'))); passed();

  const refReward = (await rows(client, "SELECT id FROM growth.reward_ledger WHERE source_kind='referral' AND source_id=$1", [referred]))[0].id;
  await client.query("UPDATE growth.reward_ledger SET hold_until=now()-interval '1 second' WHERE id=$1", [refReward]);
  const w0 = await wallet(listener);
  assert.equal(await as(admin, c => rows(c, "SELECT public.v3_admin_release_due_rewards('daily release') n")).then(r => r[0].n), 0, 'referral waits for KYC (D11)'); passed();
  assert.equal(Number((await as(listener, c => rows(c, 'SELECT awaiting_kyc_paisa FROM public.v3_my_rewards()')))[0].awaiting_kyc_paisa), expected); passed();
  await client.query('INSERT INTO growth.kyc_verified_listeners(listener_id,verified_by) VALUES($1,$2)', [listener, admin]);
  assert.equal(await as(admin, c => rows(c, "SELECT public.v3_admin_release_due_rewards('after KYC') n")).then(r => r[0].n), 1); passed();
  assert.equal(await wallet(listener), w0 + expected); passed();

  // Admin read RPCs (005)
  const tasksList = await as(admin, c => rows(c, 'SELECT * FROM public.v3_admin_tasks()'));
  assert.ok(tasksList.some(t => t.id === task && t.reward_kind === 'cash' && t.reward_paisa === 9000)); passed();
  const refs = await as(admin, c => rows(c, 'SELECT * FROM public.v3_admin_referrals(true)'));
  const refRow = refs.find(r => r.referred_guest_id === referred);
  assert.ok(refRow && refRow.referrer_listener_id === listener && refRow.referrer_kyc_verified === true && refRow.settled_at); passed();
  assert.ok((await as(admin, c => rows(c, 'SELECT * FROM public.v3_admin_referrals(false)'))).some(r => r.referred_guest_id === fresh)); passed();
  await as(listener, c => assert.rejects(() => c.query('SELECT * FROM public.v3_admin_reward_list()'), msg('admin_required'))); passed();
  const holdTask = (await as(admin, c => rows(c,
    "SELECT public.v3_admin_save_task(NULL,'personal_growth','অডিও','অডিও মান যাচাই করুন।','manual','none','badge',NULL,NULL,NULL,false,false,true,'cash task hold') id")))[0].id;
  await as(admin, c => c.query("SELECT public.v3_admin_set_task_reward($1,'cash',1500,'audio check reward')", [holdTask]));
  const ph = (await as(other, c => rows(c, 'SELECT public.v3_start_task($1) id', [holdTask])))[0].id;
  await as(other, c => c.query('SELECT public.v3_submit_task($1,NULL)', [holdTask]));
  await as(admin, c => c.query("SELECT public.v3_admin_review_task($1,true,'audio fine')", [ph]));
  const reason = async id => (await as(admin, c => rows(c, 'SELECT release_blocked_reason r FROM public.v3_admin_reward_list() WHERE source_id=$1', [id])))[0].r;
  assert.equal(await reason(ph), 'hold'); passed();
  await client.query("UPDATE growth.reward_ledger SET hold_until=now()-interval '1 second' WHERE source_id=$1", [ph]);
  assert.equal(await reason(ph), null, 'releasable'); passed();
  await client.query("INSERT INTO public.support_threads(user_id,nickname,blocked) VALUES($1,'blocked listener',true)", [other]);
  assert.equal(await reason(ph), 'blocked'); passed();
  assert.equal(await reason(referred), null, 'released rows carry no reason'); passed();

  // Locking the money flags again stops any further release.
  await client.query("UPDATE growth.feature_flags SET enabled=false, locked_off=true WHERE key IN ('opportunity.cash_rewards_enabled','opportunity.referral_rewards_enabled')");
  const task3 = (await as(admin, c => rows(c,
    "SELECT public.v3_admin_save_task(NULL,'personal_growth','প্রোফাইল','প্রোফাইল সম্পূর্ণ করুন।','manual','none','badge',NULL,NULL,NULL,false,false,true,'cash task 3') id")))[0].id;
  await as(admin, c => c.query("SELECT public.v3_admin_set_task_reward($1,'cash',1000,'profile reward')", [task3]));
  await as(listener, c => assert.rejects(() => c.query('SELECT public.v3_start_task($1)', [task3]), msg('feature_off'))); passed();
  assert.equal(await reason(ph), 'flag_off'); passed();

  // --- 007: staff role permissions (security review HIGH-1) -------------------
  // Only runs when the admin RBAC migrations are present (admin_core.require).
  if ((await rows(client, "SELECT to_regprocedure('admin_core.require(text)') IS NOT NULL ok"))[0].ok) {
    const staff = async roles => {
      const id = await account('admin');
      await client.query('INSERT INTO admin_core.staff_roles(user_id,roles,updated_by) VALUES($1,$2,$3)', [id, roles, admin]);
      return id;
    };
    const viewer = await staff(['viewer']);
    const support = await staff(['support']);
    const finance = await staff(['finance']);
    const operations = await staff(['operations']);
    const denied = p => e => e.code === '42501' && String(e.message) === `Permission ${p} required`;
    await as(viewer, c => assert.rejects(() => c.query("SELECT public.v3_admin_release_due_rewards('viewer tries release')"), denied('rewards.manage'))); passed();
    await as(viewer, c => assert.rejects(() => c.query("SELECT public.v3_admin_reverse_reward($1,'viewer tries reverse')", [crypto.randomUUID()]), denied('rewards.manage'))); passed();
    await as(viewer, c => assert.rejects(() => c.query("SELECT public.v3_admin_set_reward_settings(7,NULL,NULL,NULL,'viewer tries settings')"), denied('rewards.manage'))); passed();
    await as(viewer, c => assert.rejects(() => c.query("SELECT public.v3_admin_set_feature_flag('opportunity.centre_enabled',true,'viewer tries flag')"), denied('flags.manage'))); passed();
    assert.ok(Array.isArray(await as(viewer, c => rows(c, 'SELECT * FROM public.v3_admin_reward_list(NULL)'))), 'viewer can read rewards'); passed();
    await as(support, c => assert.rejects(() => c.query('SELECT * FROM public.v3_admin_reward_list(NULL)'), denied('rewards.read'))); passed();
    await as(support, c => assert.rejects(() => c.query('SELECT * FROM public.v3_admin_referrals(NULL)'), denied('rewards.read'))); passed();
    await as(viewer, c => assert.rejects(() => c.query("SELECT public.v3_admin_save_policy('terms','x','y',NULL,'viewer edits terms')"), denied('settings.manage'))); passed();
    await as(finance, c => assert.rejects(() => c.query('SELECT * FROM public.v3_admin_policies()'), denied('settings.manage'))); passed();
    assert.ok((await as(operations, c => rows(c, 'SELECT * FROM public.v3_admin_policies()'))).length >= 4, 'operations can manage policy text'); passed();
    await as(finance, c => assert.rejects(() => c.query("SELECT public.v3_admin_set_feature_flag('opportunity.centre_enabled',true,'finance tries flag')"), denied('flags.manage'))); passed();
    await as(operations, c => assert.rejects(() => c.query("SELECT public.v3_admin_release_due_rewards('ops tries release')"), denied('rewards.manage'))); passed();
    assert.equal(await as(finance, c => rows(c, "SELECT public.v3_admin_release_due_rewards('finance release') n")).then(r => typeof r[0].n), 'number', 'finance may release'); passed();
    const deniedRows = await rows(client, "SELECT count(*) n FROM public.cash_ledger WHERE note LIKE '%tries%'");
    assert.equal(Number(deniedRows[0].n), 0, 'denied calls wrote no money'); passed();
  }

  assert.equal(Number((await rows(client, 'SELECT count(*) FROM public.cash_wallets w WHERE w.balance_paisa<>(SELECT coalesce(sum(l.paisa),0) FROM public.cash_ledger l WHERE l.user_id=w.user_id)'))[0].count), 0, 'wallets reconcile with ledger'); passed();
  console.log(`PASS ${checks} V3 money/break/consent checks covering Break dispatch filter, consent timing, locked amounts, held reward balance, one-time wallet transfer, reversal, referral contribution, referrer exclusion and KYC gate`);
  return checks;
}
