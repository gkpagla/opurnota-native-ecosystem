import assert from 'node:assert/strict';
import crypto from 'node:crypto';

// V3 growth sandbox tests. Every client call runs as the real `authenticated` role
// so grants, SECURITY DEFINER and flag checks are exercised the way Supabase would.
export async function runV3GrowthTests(client, newClient) {
  let checks = 0;
  let phone = 100;
  const passed = () => { checks += 1; };
  const code = c => e => e.code === c;
  const msg = m => e => String(e.message).startsWith(m);

  async function account(role) {
    const id = crypto.randomUUID();
    await client.query('INSERT INTO auth.users(id) VALUES($1)', [id]);
    await client.query('INSERT INTO public.profiles(id,nickname,phone,role,is_verified) VALUES($1,$2,$3,$4,true)',
      [id, `Synthetic V3 ${role}`, `019${String(phone++).padStart(8, '0')}`, role]);
    await client.query('INSERT INTO public.cash_wallets(user_id) VALUES($1)', [id]);
    return id;
  }
  async function as(id, fn, { aal = 'aal2', connection = client } = {}) {
    await connection.query("SELECT set_config('request.jwt.claims',$1,false)", [JSON.stringify({ sub: id, role: 'authenticated', aal })]);
    await connection.query('SET ROLE authenticated');
    try { return await fn(connection); } finally { await connection.query('RESET ROLE'); }
  }
  const one = async (c, sql, params = []) => (await c.query(sql, params)).rows;
  const ledgerCount = async () => Number((await client.query('SELECT count(*) FROM public.cash_ledger')).rows[0].count);

  const ledgerBefore = await ledgerCount();
  const guest = await account('a');
  const guest2 = await account('a');
  const listener = await account('b');
  const listener2 = await account('b');
  const blockedListener = await account('b');
  const admin = await account('admin');
  await client.query("INSERT INTO public.support_threads(user_id,nickname,blocked) VALUES($1,'blocked synthetic',true)", [blockedListener]);

  // --- Additive-only guarantees ---------------------------------------------
  const fkToLive = await one(client, `SELECT conname FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace
    JOIN pg_class r ON r.oid=c.confrelid JOIN pg_namespace rn ON rn.oid=r.relnamespace
    WHERE c.contype='f' AND n.nspname='growth' AND rn.nspname<>'growth'`);
  assert.equal(fkToLive.length, 0); passed();
  const liveTriggers = await one(client, `SELECT tg.tgname FROM pg_trigger tg JOIN pg_proc p ON p.oid=tg.tgfoid JOIN pg_namespace pn ON pn.oid=p.pronamespace
    JOIN pg_class t ON t.oid=tg.tgrelid JOIN pg_namespace tn ON tn.oid=t.relnamespace
    WHERE pn.nspname='growth' AND tn.nspname<>'growth'`);
  assert.equal(liveTriggers.length, 0); passed();
  const nonV3Public = await one(client, `SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.prosecdef AND p.proname LIKE 'v3%' AND NOT p.proname LIKE 'v3\\_%'`);
  assert.equal(nonV3Public.length, 0); passed();
  const v3Defs = await one(client, `SELECT p.proname, p.proconfig FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname LIKE 'v3\\_%'`);
  assert.ok(v3Defs.length >= 20); passed();
  assert.ok(v3Defs.every(f => (f.proconfig ?? []).some(s => s.startsWith('search_path='))), 'every v3 RPC pins search_path'); passed();

  // --- Access control --------------------------------------------------------
  await client.query("SELECT set_config('request.jwt.claims','{}',false)");
  await client.query('SET ROLE anon');
  await assert.rejects(() => client.query('SELECT * FROM public.v3_feature_flags()'), code('42501')); passed();
  await client.query('RESET ROLE');
  await as(guest, async c => {
    await assert.rejects(() => c.query('SELECT * FROM growth.feature_flags'), code('42501')); passed();
    await assert.rejects(() => c.query('SELECT * FROM growth.audit_log'), code('42501')); passed();
    await assert.rejects(() => c.query('SELECT growth.actor()'), code('42501')); passed();
  });

  // --- Feature flags -----------------------------------------------------------
  const flags = Object.fromEntries((await as(guest, c => one(c, 'SELECT * FROM public.v3_feature_flags()'))).map(r => [r.key, r.enabled]));
  assert.equal(flags['terminology.session_mode_v3'], true); passed();
  assert.equal(flags['categories.guest_discovery_filter'], false); passed();
  assert.equal(flags['opportunity.cash_rewards_enabled'], false); passed();
  assert.equal(flags['auth.registration_otp_enabled'], false); assert.equal(flags['ux.dark_theme'], true); passed();
  assert.equal(Object.keys(flags).length, 26); passed();
  assert.deepEqual((await one(client, "SELECT key FROM growth.feature_flags WHERE locked_off ORDER BY key")).map(r => r.key),
    ['calls.scheduled_bookings','gamification.badges_streaks','opportunity.cash_rewards_enabled','opportunity.referral_rewards_enabled','wallet.tips_additive']); passed();
  await as(admin, c => c.query("SELECT public.v3_admin_configure_feature_flag('auth.registration_otp_enabled',true,NULL,NULL,NULL,NULL,'otp switch drill')"));
  assert.equal((await as(guest, c => one(c, "SELECT enabled FROM public.v3_feature_flags() WHERE key='auth.registration_otp_enabled'")))[0].enabled, true); passed();
  await as(admin, c => c.query("SELECT public.v3_admin_set_feature_flag('auth.registration_otp_enabled',false,'otp switch drill off')"));
  await as(admin, c => assert.rejects(() => c.query("SELECT public.v3_admin_set_feature_flag('wallet.tips_additive',true,'try money early')"), msg('flag_locked_off'))); passed();
  const listenerFlags = Object.fromEntries((await as(listener, c => one(c, 'SELECT * FROM public.v3_feature_flags()'))).map(r => [r.key, r.enabled]));
  assert.equal(listenerFlags['opportunity.centre_enabled'], false); passed();
  await as(guest, c => assert.rejects(() => c.query("SELECT public.v3_admin_set_feature_flag('categories.guest_discovery_filter',true,'not an admin')"), msg('admin_required'))); passed();
  await as(admin, c => assert.rejects(() => c.query("SELECT public.v3_admin_set_feature_flag('categories.guest_discovery_filter',true,'no mfa session')"), msg('admin_required')), { aal: 'aal1' }); passed();
  await as(admin, c => assert.rejects(() => c.query("SELECT public.v3_admin_set_feature_flag('categories.guest_discovery_filter',true,'')"), msg('reason_required'))); passed();
  await as(admin, c => assert.rejects(() => c.query("SELECT public.v3_admin_set_feature_flag('opportunity.cash_rewards_enabled',true,'try money early')"), msg('flag_locked_off'))); passed();
  await as(admin, c => assert.rejects(() => c.query("SELECT public.v3_admin_set_feature_flag('opportunity.referral_rewards_enabled',true,'try money early')"), msg('flag_locked_off'))); passed();
  await as(admin, c => assert.rejects(() => c.query("SELECT public.v3_admin_set_feature_flag('no.such_flag',true,'unknown flag test')"), msg('unknown_flag'))); passed();

  // Full flag config: kill switch, rollout, roles, version. Locked money flags stay off.
  const flagFor = async (id, key) => (await as(id, c => one(c, 'SELECT * FROM public.v3_feature_flags() WHERE key=$1', [key])))[0];
  assert.equal((await flagFor(guest, 'terminology.session_mode_v3')).min_app_version, '0.1.0'); passed();
  await as(admin, c => c.query("SELECT public.v3_admin_configure_feature_flag('terminology.session_mode_v3',NULL,NULL,NULL,NULL,true,'kill switch drill')"));
  assert.equal((await flagFor(guest, 'terminology.session_mode_v3')).enabled, false, 'kill switch wins over enabled'); passed();
  await as(admin, c => c.query("SELECT public.v3_admin_configure_feature_flag('terminology.session_mode_v3',NULL,0,NULL,'1.2.0',false,'rollout zero drill')"));
  const zero = await flagFor(guest, 'terminology.session_mode_v3');
  assert.equal(zero.enabled, false); assert.equal(zero.min_app_version, '1.2.0'); passed();
  await as(admin, c => c.query("SELECT public.v3_admin_configure_feature_flag('terminology.session_mode_v3',NULL,100,ARRAY['b'],'0.1.0',NULL,'listener only drill')"));
  assert.equal((await flagFor(guest, 'terminology.session_mode_v3')).enabled, false); assert.equal((await flagFor(listener, 'terminology.session_mode_v3')).enabled, true); passed();
  await as(admin, c => c.query("SELECT public.v3_admin_configure_feature_flag('terminology.session_mode_v3',NULL,NULL,ARRAY['a','b','admin'],NULL,NULL,'restore defaults')"));
  assert.equal((await flagFor(guest, 'terminology.session_mode_v3')).enabled, true); passed();
  await as(admin, c => assert.rejects(() => c.query("SELECT public.v3_admin_configure_feature_flag('opportunity.cash_rewards_enabled',true,NULL,NULL,NULL,NULL,'try money early')"), msg('flag_locked_off'))); passed();
  await as(admin, c => c.query("SELECT public.v3_admin_configure_feature_flag('opportunity.cash_rewards_enabled',NULL,NULL,NULL,NULL,true,'kill switch on money flag is allowed')"));
  await as(admin, c => assert.rejects(() => c.query("SELECT public.v3_admin_configure_feature_flag('terminology.session_mode_v3',NULL,101,NULL,NULL,NULL,'bad rollout')"), code('23514'))); passed();
  await as(guest, c => assert.rejects(() => c.query("SELECT public.v3_admin_configure_feature_flag('terminology.session_mode_v3',false,NULL,NULL,NULL,NULL,'not admin')"), msg('admin_required'))); passed();

  // --- Categories (flag OFF first) ---------------------------------------------
  await as(listener, c => assert.rejects(() => c.query("SELECT public.v3_set_my_categories(ARRAY['friendly_talk'])"), msg('feature_off:categories.listener_profile_tags'))); passed();
  await as(admin, async c => {
    await c.query("SELECT public.v3_admin_set_feature_flag('categories.listener_profile_tags',true,'sandbox test enable')");
    await c.query("SELECT public.v3_admin_set_feature_flag('categories.guest_discovery_filter',true,'sandbox test enable')");
  });
  // Single audit log (006): growth actions land in admin_core.audit_log with target_type 'growth'.
  const audit = await one(client, "SELECT actor_id, reason FROM admin_core.audit_log WHERE target_type='growth' AND action='feature_flag.set' AND target_id LIKE 'categories.%' ORDER BY id");
  assert.equal((await one(client, 'SELECT count(*)::int n FROM growth.audit_log'))[0].n, 0, 'fallback log unused when admin foundation is present'); passed();
  assert.equal((await one(client, "SELECT count(*)::int n FROM admin_core.audit_log WHERE target_type='growth' AND action='feature_flag.configure'"))[0].n, 6); passed();
  assert.equal(audit.length, 2); assert.equal(audit[0].actor_id, admin); assert.equal(audit[0].reason, 'sandbox test enable'); passed();
  await assert.rejects(() => client.query("UPDATE admin_core.audit_log SET reason=NULL WHERE target_type='growth'"), msg('Audit log is append-only')); passed();
  await assert.rejects(() => client.query('UPDATE growth.audit_log SET reason=NULL'), msg('growth.audit_log is append-only')); passed();
  await assert.rejects(() => client.query('DELETE FROM growth.audit_log'), msg('growth.audit_log is append-only')); passed();

  const cats = await as(guest, c => one(c, 'SELECT * FROM public.v3_service_categories()'));
  assert.equal(cats.length, 12, 'scheduled category inactive until booking exists'); passed();
  assert.equal((await one(client, 'SELECT count(*)::int n FROM growth.service_categories')).at(0).n, 13); passed();
  await as(guest, c => assert.rejects(() => c.query("SELECT public.v3_set_my_categories(ARRAY['friendly_talk'])"), msg('listener_only'))); passed();
  await as(listener, async c => {
    await assert.rejects(() => c.query("SELECT public.v3_set_my_categories(ARRAY[]::text[])"), msg('category_count_1_to_5')); passed();
    await assert.rejects(() => c.query("SELECT public.v3_set_my_categories(ARRAY['friendly_talk','mon_khule_bolun','probasher_golpo','diner_golpo','anondo_bhagabhagi','ekakitter_shongi'])"), msg('category_count_1_to_5')); passed();
    await assert.rejects(() => c.query("SELECT public.v3_set_my_categories(ARRAY['made_up'])"), msg('unknown_or_inactive_category')); passed();
    await assert.rejects(() => c.query("SELECT public.v3_set_my_categories(ARRAY['scheduled_friendly'])"), msg('unknown_or_inactive_category')); passed();
    await assert.rejects(() => c.query("SELECT public.v3_set_my_categories(ARRAY['friendly_talk'],'probasher_golpo')"), msg('primary_not_selected')); passed();
    await c.query("SELECT public.v3_set_my_categories(ARRAY['friendly_talk','probasher_golpo','friendly_talk'],'probasher_golpo')");
    const mine = await one(c, 'SELECT * FROM public.v3_my_categories()');
    assert.deepEqual(mine, [{ category_id: 'probasher_golpo', is_primary: true }, { category_id: 'friendly_talk', is_primary: false }]); passed();
  });
  await as(blockedListener, c => assert.rejects(() => c.query("SELECT public.v3_set_my_categories(ARRAY['friendly_talk'])"), msg('account_blocked'))); passed();
  await client.query("INSERT INTO growth.listener_categories(listener_id,category_id) VALUES($1,'diner_golpo')", [blockedListener]);

  const tags = await as(guest, c => one(c, 'SELECT * FROM public.v3_listener_tags($1)', [[listener, listener2, blockedListener, guest2]]));
  assert.deepEqual(tags.map(t => t.listener_id).sort(), [listener, listener2].sort(), 'blocked listeners and guests are not returned'); passed();
  const t1 = tags.find(t => t.listener_id === listener);
  assert.deepEqual(t1.category_ids, ['probasher_golpo', 'friendly_talk']); assert.equal(t1.primary_category_id, 'probasher_golpo'); assert.equal(t1.level_code, null); passed();

  // --- Achievement badges -------------------------------------------------------
  await as(admin, c => assert.rejects(() => c.query("SELECT public.v3_admin_set_listener_level($1,'silver','x')", [listener]), msg('reason_required'))); passed();
  await as(admin, c => assert.rejects(() => c.query("SELECT public.v3_admin_set_listener_level($1,'silver','guest is not a listener')", [guest]), msg('listener_only'))); passed();
  await as(admin, c => c.query("SELECT public.v3_admin_set_listener_level($1,'silver','verified quality milestones')", [listener]));
  assert.equal((await as(guest, c => one(c, 'SELECT * FROM public.v3_listener_tags($1)', [[listener]])))[0].level_code, null, 'badge hidden while flag off'); passed();
  await as(admin, c => c.query("SELECT public.v3_admin_set_feature_flag('achievements.listener_tiers',true,'sandbox test enable')"));
  assert.equal((await as(guest, c => one(c, 'SELECT * FROM public.v3_listener_tags($1)', [[listener]])))[0].level_code, 'silver'); passed();

  // --- Session topic (display only, live dispatch untouched) -------------------
  const rate = (await one(client, "SELECT * FROM public.cash_rates WHERE media='audio'"))[0];
  const dispatch = (await one(client, "INSERT INTO public.cash_dispatches(caller_id,listener_id,media,customer_paisa,listener_paisa,state) VALUES($1,$2,'audio',$3,$4,'ringing') RETURNING id",
    [guest, listener, rate.customer_paisa, rate.listener_paisa]))[0].id;
  const dispatchBefore = (await one(client, 'SELECT to_jsonb(d) j FROM public.cash_dispatches d WHERE id=$1', [dispatch]))[0].j;
  await as(guest2, c => assert.rejects(() => c.query("SELECT public.v3_set_session_topic($1,'probasher_golpo')", [dispatch]), msg('dispatch_not_found'))); passed();
  await as(guest, c => assert.rejects(() => c.query("SELECT public.v3_set_session_topic($1,'scheduled_friendly')", [dispatch]), msg('unknown_or_inactive_category'))); passed();
  await as(guest, c => c.query("SELECT public.v3_set_session_topic($1,'probasher_golpo')", [dispatch]));
  await as(guest, c => c.query("SELECT public.v3_set_session_topic($1,'diner_golpo')", [dispatch]));
  assert.deepEqual(await as(listener, c => one(c, 'SELECT * FROM public.v3_session_topic($1)', [dispatch])), [{ category_id: 'probasher_golpo', label_bn: 'প্রবাসের গল্প' }], 'first topic wins, listener can read it'); passed();
  assert.deepEqual(await as(guest2, c => one(c, 'SELECT * FROM public.v3_session_topic($1)', [dispatch])), [], 'strangers see nothing'); passed();
  assert.deepEqual((await one(client, 'SELECT to_jsonb(d) j FROM public.cash_dispatches d WHERE id=$1', [dispatch]))[0].j, dispatchBefore, 'live dispatch row unchanged'); passed();

  // --- Policy and consent ---------------------------------------------------------
  const pol = await as(guest, c => one(c, 'SELECT doc,version,accepted FROM public.v3_current_policies()'));
  assert.deepEqual(pol, [{ doc: 'community', version: 1, accepted: false }]); passed();
  await as(guest, c => assert.rejects(() => c.query("SELECT public.v3_accept_policy('community',1,false)"), msg('age_18_required'))); passed();
  await as(guest, c => c.query("SELECT public.v3_accept_policy('community',1,true)"));
  await as(guest, c => c.query("SELECT public.v3_accept_policy('community',1,true)"));
  assert.equal((await as(guest, c => one(c, 'SELECT accepted FROM public.v3_current_policies()')))[0].accepted, true); passed();
  // 008: demo Terms/Privacy/Refund are seeded as unpublished demo drafts (never consent, never published).
  const demos = await one(client, "SELECT doc,version,is_demo,published_at FROM growth.policy_documents WHERE is_demo ORDER BY doc");
  assert.deepEqual(demos.map(d => [d.doc, d.version, d.published_at]), [['privacy', 1, null], ['refund', 1, null], ['terms', 1, null]]); passed();
  await client.query("SELECT set_config('request.jwt.claims','{}',false)");
  await client.query('SET ROLE anon');
  const anonTerms = (await one(client, "SELECT * FROM public.v3_public_policy('terms')"))[0];
  assert.equal(anonTerms.is_demo, true, 'anon sees demo terms before anything is published'); passed();
  assert.ok(anonTerms.body_bn.startsWith('ডেমো খসড়া'), 'demo text says it is a demo'); passed();
  assert.equal((await one(client, "SELECT * FROM public.v3_public_policy('wallet')")).length, 0, 'unknown doc returns nothing'); passed();
  await assert.rejects(() => client.query('SELECT * FROM public.v3_admin_policies()'), code('42501')); passed();
  await assert.rejects(() => client.query('SELECT * FROM public.v3_current_policies()'), code('42501')); passed();
  await client.query('RESET ROLE');
  await as(admin, c => assert.rejects(() => c.query("SELECT public.v3_admin_publish_policy('terms',1,'try publishing demo')"), msg('demo_cannot_publish'))); passed();
  await as(guest, c => assert.rejects(() => c.query('SELECT * FROM public.v3_admin_policies()'), msg('admin_required'))); passed();
  assert.equal((await as(admin, c => one(c, 'SELECT * FROM public.v3_admin_policies()'))).length, 4); passed();
  assert.ok((await as(admin, c => one(c, "SELECT body_bn FROM public.v3_admin_policy_version('refund',1)")))[0].body_bn.includes('টাকা')); passed();
  await as(admin, c => assert.rejects(() => c.query("SELECT public.v3_admin_save_policy('terms','','x',NULL,'empty title')"), code('23514'))); passed();

  const termsVersion = (await as(admin, c => one(c, "SELECT public.v3_admin_save_policy('terms','শর্তাবলি','খসড়া',NULL,'legal draft for review') v")))[0].v;
  assert.equal(termsVersion, 2, 'new version after the demo draft'); passed();
  await as(guest, c => assert.rejects(() => c.query('SELECT public.v3_accept_policy($1,$2,true)', ['terms', termsVersion]), msg('unknown_policy'))); passed();
  assert.equal((await as(guest, c => one(c, 'SELECT doc FROM public.v3_current_policies()'))).length, 1, 'drafts are hidden'); passed();
  assert.equal((await as(guest, c => one(c, "SELECT is_demo FROM public.v3_public_policy('terms')")))[0].is_demo, true, 'real draft stays hidden, demo still shown'); passed();
  await as(admin, c => c.query('SELECT public.v3_admin_publish_policy($1,$2,$3)', ['terms', termsVersion, 'lawyer approved in sandbox']));
  assert.deepEqual((await as(guest, c => one(c, 'SELECT doc,accepted FROM public.v3_current_policies()'))).map(r => r.doc), ['community', 'terms']); passed();
  const pubTerms = (await as(guest, c => one(c, "SELECT version,is_demo,body_bn FROM public.v3_public_policy('terms')")))[0];
  assert.deepEqual([pubTerms.version, pubTerms.is_demo, pubTerms.body_bn], [termsVersion, false, 'খসড়া'], 'published text replaces the demo'); passed();
  assert.equal((await as(admin, c => one(c, "SELECT is_live FROM public.v3_admin_policies() WHERE doc='terms' AND version=$1", [termsVersion])))[0].is_live, true); passed();
  await as(admin, c => assert.rejects(() => c.query('SELECT public.v3_admin_publish_policy($1,$2,$3)', ['terms', termsVersion, 'publish twice']), msg('not_a_draft'))); passed();

  // --- Report category --------------------------------------------------------------
  const report = (await one(client, "INSERT INTO public.reports(id,reporter_id,reported_id,reason,status,created_at) VALUES(gen_random_uuid(),$1,$2,'synthetic','open',now()) RETURNING id", [guest, listener]))[0].id;
  await as(guest2, c => assert.rejects(() => c.query("SELECT public.v3_tag_report($1,'harassment')", [report]), msg('report_not_found'))); passed();
  await as(guest, c => assert.rejects(() => c.query("SELECT public.v3_tag_report($1,'not_a_category')", [report]), code('23514'))); passed();
  await as(guest, c => c.query("SELECT public.v3_tag_report($1,'harassment')", [report]));
  assert.equal((await one(client, 'SELECT category FROM growth.report_details WHERE report_id=$1', [report]))[0].category, 'harassment'); passed();

  // --- Opportunity Centre (non-cash) -------------------------------------------------
  await as(listener, c => assert.rejects(() => c.query('SELECT * FROM public.v3_opportunity_tasks()'), msg('feature_off:opportunity.centre_enabled'))); passed();
  await as(admin, c => c.query("SELECT public.v3_admin_set_feature_flag('opportunity.centre_enabled',true,'sandbox test enable')"));
  await assert.rejects(() => client.query("INSERT INTO growth.tasks(track,title_bn,instructions_bn,verification,proof_kind,reward_kind,created_by) VALUES('personal_growth','টাকা','টাকার কাজ পরীক্ষা','manual','none','cash',$1)", [admin]), code('23514'), 'cash task needs an amount'); passed();
  const save = (c, max, verification = 'manual', proof = 'link', consent = false) => c.query(
    "SELECT public.v3_admin_save_task(NULL,'creative_content','মন ভালো করার বার্তা','নিজের লেখা একটি ছোট বার্তা জমা দিন।',$1,$2,'badge','writer',$3,NULL,false,$4,true,'sandbox task') id",
    [verification, proof, max, consent]);
  const task = (await as(admin, c => save(c, 1, 'manual', 'text', true))).rows[0].id;
  await as(guest, c => assert.rejects(() => c.query('SELECT public.v3_start_task($1)', [task]), msg('listener_only'))); passed();
  const p1 = (await as(listener, c => one(c, 'SELECT public.v3_start_task($1) id', [task])))[0].id;
  const p1again = (await as(listener, c => one(c, 'SELECT public.v3_start_task($1) id', [task])))[0].id;
  assert.equal(p1, p1again, 'starting twice returns the same participation'); passed();
  await as(listener2, c => assert.rejects(() => c.query('SELECT public.v3_start_task($1)', [task]), msg('task_full'))); passed();

  // Concurrent start on a 1-spot task from two connections: exactly one wins.
  const raceTask = (await as(admin, c => save(c, 1))).rows[0].id;
  const [c1, c2] = [newClient(), newClient()];
  await c1.connect(); await c2.connect();
  try {
    const results = await Promise.allSettled([
      as(listener, c => c.query('SELECT public.v3_start_task($1)', [raceTask]), { connection: c1 }),
      as(listener2, c => c.query('SELECT public.v3_start_task($1)', [raceTask]), { connection: c2 }),
    ]);
    assert.equal(results.filter(r => r.status === 'fulfilled').length, 1); passed();
    assert.equal((await one(client, 'SELECT count(*)::int n FROM growth.task_participations WHERE task_id=$1', [raceTask]))[0].n, 1); passed();
  } finally { await c1.end(); await c2.end(); }

  await as(listener, async c => {
    await assert.rejects(() => c.query("SELECT public.v3_submit_task($1,'',true)", [task]), msg('proof_required')); passed();
    await assert.rejects(() => c.query("SELECT public.v3_submit_task($1,'আজ ভালো থাকুন',false)", [task]), msg('usage_consent_required')); passed();
    await c.query("SELECT public.v3_submit_task($1,'আজ ভালো থাকুন',true)", [task]);
    await assert.rejects(() => c.query("SELECT public.v3_submit_task($1,'আবার',true)", [task]), msg('invalid_transition')); passed();
  });
  assert.equal((await one(client, 'SELECT status FROM growth.task_participations WHERE id=$1', [p1]))[0].status, 'under_review'); passed();
  const queue = await as(admin, c => one(c, 'SELECT * FROM public.v3_admin_task_queue()'));
  assert.ok(queue.some(q => q.participation_id === p1)); passed();
  await as(listener, c => assert.rejects(() => c.query('SELECT * FROM public.v3_admin_task_queue()'), msg('admin_required'))); passed();
  await as(admin, c => assert.rejects(() => c.query("SELECT public.v3_admin_review_task($1,false,'')", [p1]), msg('reason_required'))); passed();
  await as(admin, c => c.query("SELECT public.v3_admin_review_task($1,false,'বার্তাটি মৌলিক নয়')", [p1]));
  const mine = await as(listener, c => one(c, 'SELECT my_status,my_rejection_reason FROM public.v3_opportunity_tasks() WHERE task_id=$1', [task]));
  assert.deepEqual(mine, [{ my_status: 'rejected', my_rejection_reason: 'বার্তাটি মৌলিক নয়' }]); passed();
  await as(listener, c => assert.rejects(() => c.query("SELECT public.v3_appeal_task($1,'')", [task]), msg('appeal_text_required'))); passed();
  await as(listener, c => c.query("SELECT public.v3_appeal_task($1,'নিজের লেখা, আবার দেখুন')", [task]));
  await as(admin, c => c.query("SELECT public.v3_admin_review_task($1,true,'appeal accepted after review')", [p1]));
  assert.equal((await one(client, 'SELECT status FROM growth.task_participations WHERE id=$1', [p1]))[0].status, 'approved'); passed();
  await as(admin, c => assert.rejects(() => c.query("SELECT public.v3_admin_review_task($1,true,'approve twice')", [p1]), msg('invalid_transition'))); passed();

  const autoTask = (await as(admin, c => save(c, null, 'automatic', 'none'))).rows[0].id;
  await as(listener2, async c => { await c.query('SELECT public.v3_start_task($1)', [autoTask]); await c.query('SELECT public.v3_submit_task($1,NULL)', [autoTask]); });
  assert.equal((await one(client, 'SELECT status FROM growth.task_participations WHERE task_id=$1', [autoTask]))[0].status, 'submitted'); passed();

  // --- Money untouched -------------------------------------------------------------
  assert.equal(await ledgerCount(), ledgerBefore, 'V3 calls wrote nothing to cash_ledger'); passed();
  assert.equal(Number((await client.query('SELECT count(*) FROM public.cash_wallets w WHERE w.balance_paisa<>(SELECT coalesce(sum(l.paisa),0) FROM public.cash_ledger l WHERE l.user_id=w.user_id)')).rows[0].count), 0); passed();

  console.log(`PASS ${checks} V3 growth checks covering additive-only schema, grants, flags, locked money flags, audit log, categories, topics, badges, policy consent, reports and non-cash tasks`);
  return checks;
}
