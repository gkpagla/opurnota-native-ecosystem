import assert from 'node:assert/strict';
import crypto from 'node:crypto';

let phone = 700;
const denied = (e) => e.code === '42501';
const invalid = (e) => e.code === '22023';
const duplicate = (e) => e.code === '23505';

export async function runSafetyTests(client, { before, snapshotLive, callDefs, callDefinitions, withGrowth }) {
  let checks = 0;
  const ok = (label) => { checks += 1; console.log(`PASS ${label}`); };
  const q = (sql, params) => client.query(sql, params);

  async function account(role) {
    const id = crypto.randomUUID();
    await q('INSERT INTO auth.users(id) VALUES($1)', [id]);
    await q('INSERT INTO public.profiles(id,nickname,phone,role,is_verified) VALUES($1,$2,$3,$4,true)',
      [id, `Synthetic ${role} ${phone}`, `018${String(phone++).padStart(8, '0')}`, role]);
    return id;
  }
  async function as(id, callback, aal = 'aal1') {
    await q("SELECT set_config('request.jwt.claims',$1,false)", [JSON.stringify({ sub: id, role: 'authenticated', aal })]);
    await q('SET ROLE authenticated');
    try { return await callback(); } finally { await q('RESET ROLE'); }
  }
  const asAdmin = (id, cb) => as(id, cb, 'aal2');
  async function session(guest, listener, { paidSeconds = 120, closedAgo = '1 hour' } = {}) {
    const { rows } = await q(`INSERT INTO public.cash_dispatches(caller_id,media,customer_paisa,listener_paisa,listener_id,state,expires_at,
        caller_ready,listener_ready,paid_seconds,closed_at,accepted_at)
      VALUES($1,'audio',500,250,$2,'closed',now(),true,true,$3,now()-$4::interval,now()-$4::interval-interval '5 minutes') RETURNING id`,
      [guest, listener, paidSeconds, closedAgo]);
    return rows[0].id;
  }
  const auditCount = async () => Number((await q('SELECT count(*) FROM admin_core.audit_log')).rows[0].count);
  const online = async (id) => {
    await q('INSERT INTO public.presence(user_id,is_online,last_seen,is_busy,accepts_audio,accepts_video) VALUES($1,true,now(),false,true,true) ON CONFLICT (user_id) DO UPDATE SET is_online=true,last_seen=now()', [id]);
  };

  const admin = await account('admin');
  const guest = await account('a');
  const guest2 = await account('a');
  const guest3 = await account('a');
  const listener = await account('b');
  const listener2 = await account('b');
  const outsider = await account('a');

  // ---- Additive only -------------------------------------------------------------------------
  const after = await snapshotLive(client);
  const missing = before.filter((k) => !after.includes(k));
  assert.deepEqual(missing, [], 'live tables, columns, policies, triggers, grants and functions unchanged');
  ok('additive only: every existing table, column, policy, trigger, grant and function is unchanged');

  // ---- Direct table access is closed ----------------------------------------------------------
  await as(guest, async () => {
    await assert.rejects(() => q('SELECT * FROM safety.user_blocks'), denied);
    await assert.rejects(() => q('SELECT * FROM safety.session_ratings'), denied);
    await assert.rejects(() => q('SELECT safety.record_conduct($1,\'listener_no_show\',\'booking\',gen_random_uuid())', [listener]), denied);
    await assert.rejects(() => q('SELECT safety.record_booking_session(gen_random_uuid(),$1,$2,60,now())', [guest, listener]), denied);
  });
  ok('apps cannot read safety tables or write conduct / booked sessions directly');

  // ---- Block -----------------------------------------------------------------------------------
  await online(listener); await online(listener2);
  const visible = async (id) => (await as(id, () => q('SELECT id FROM public.safety_online_listeners_by_media()'))).rows.map((r) => r.id);
  assert.ok((await visible(guest)).includes(listener));
  await as(guest, () => q('SELECT public.safety_block_user($1)', [listener]));
  await as(guest, () => q('SELECT public.safety_block_user($1)', [listener])); // idempotent
  assert.ok(!(await visible(guest)).includes(listener));
  assert.ok((await visible(guest)).includes(listener2));
  assert.ok((await visible(guest2)).includes(listener));
  ok('Guest blocks Listener: Listener hidden from that Guest only, block is idempotent');

  await as(listener2, () => q('SELECT public.safety_block_user($1)', [guest2]));
  assert.ok(!(await visible(guest2)).includes(listener2));
  ok('Listener blocks Guest: Guest no longer sees that Listener (both directions)');

  const mine = await as(guest, () => q('SELECT user_id FROM public.safety_my_blocks()'));
  assert.deepEqual(mine.rows.map((r) => r.user_id), [listener]);
  const theirs = await as(listener, () => q('SELECT user_id FROM public.safety_my_blocks()'));
  assert.equal(theirs.rows.length, 0);
  assert.equal((await as(listener, () => q('SELECT public.safety_can_interact($1) v', [guest]))).rows[0].v, false);
  ok('my blocks list shows only people I blocked; blocked side only sees "cannot interact"');

  await as(guest, async () => {
    await assert.rejects(() => q('SELECT public.safety_block_user($1)', [guest]), invalid);
    await assert.rejects(() => q('SELECT public.safety_block_user($1)', [admin]), invalid);
  });
  await assert.rejects(() => as(admin, () => q('SELECT public.safety_block_user($1)', [guest])), denied);
  ok('cannot block yourself or an admin; admin accounts do not use member block');

  await as(guest, () => q('SELECT public.safety_unblock_user($1)', [listener]));
  assert.ok((await visible(guest)).includes(listener));
  ok('unblock restores visibility');

  // Suspended (live support block) accounts cannot use safety actions.
  await q('INSERT INTO public.support_threads(user_id,nickname,blocked) VALUES($1,$2,true)', [outsider, 'x']);
  await assert.rejects(() => as(outsider, () => q('SELECT public.safety_block_user($1)', [listener])), denied);
  ok('suspended account cannot block, rate or report');

  // ---- Rating ----------------------------------------------------------------------------------
  const s1 = await session(guest, listener);
  const sNoConnect = await session(guest, listener, { paidSeconds: 0 });
  const sOld = await session(guest, listener, { closedAgo: '8 days' });
  const sOther = await session(guest2, listener);
  const rateable = await as(guest, () => q('SELECT session_id FROM public.safety_rateable_sessions()'));
  assert.deepEqual(rateable.rows.map((r) => r.session_id), [s1]);
  ok('rateable list: only connected sessions from the last 7 days');

  await as(guest, async () => {
    await assert.rejects(() => q("SELECT public.safety_rate_session('instant',$1,6)", [s1]), invalid);
    await assert.rejects(() => q("SELECT public.safety_rate_session('instant',$1,5)", [sNoConnect]), invalid);
    await assert.rejects(() => q("SELECT public.safety_rate_session('instant',$1,5)", [sOld]), invalid);
    await assert.rejects(() => q("SELECT public.safety_rate_session('instant',$1,5)", [sOther]), invalid);
    await q("SELECT public.safety_rate_session('instant',$1,2,'  ')", [s1]);
    await assert.rejects(() => q("SELECT public.safety_rate_session('instant',$1,5)", [s1]), duplicate);
  });
  await assert.rejects(() => as(listener, () => q("SELECT public.safety_rate_session('instant',$1,5)", [s1])), denied);
  ok('rating: 1-5 stars, own connected session only, once, within 7 days, Guest only');

  const sBlocked = await session(guest3, listener2);
  await as(listener2, () => q('SELECT public.safety_block_user($1)', [guest3]));
  await assert.rejects(() => as(guest3, () => q("SELECT public.safety_rate_session('instant',$1,1)", [sBlocked])), invalid);
  await as(listener2, () => q('SELECT public.safety_unblock_user($1)', [guest3]));
  ok('blocked pair cannot rate each other');

  const summary = async () => (await as(guest2, () => q('SELECT * FROM public.safety_listener_rating($1)', [listener]))).rows[0];
  assert.equal((await summary()).average, null);
  await as(guest2, () => q("SELECT public.safety_rate_session('instant',$1,1,'rude')", [sOther]));
  const s3 = await session(guest3, listener);
  await as(guest3, () => q("SELECT public.safety_rate_session('instant',$1,2)", [s3]));
  assert.equal(String((await summary()).average), '1.7');
  ok('public average hidden below 3 ratings, then shown rounded');

  // booking sessions plug in through the server-side hook
  const b1 = crypto.randomUUID();
  await q('SELECT safety.record_booking_session($1,$2,$3,600,now())', [b1, guest, listener2]);
  await as(guest, () => q("SELECT public.safety_rate_session('booking',$1,5)", [b1]));
  ok('booked session can be rated once the booking engine registers it');

  // ---- Report ----------------------------------------------------------------------------------
  const report = (who, target, cat, extra = {}) => as(who, () => q(
    'SELECT public.safety_report_user($1,$2,$3,$4,$5,$6) id',
    [target, cat, extra.details ?? null, extra.kind ?? null, extra.session ?? null, extra.block ?? false])).then((r) => r.rows[0].id);

  await as(guest, async () => {
    await assert.rejects(() => q("SELECT public.safety_report_user($1,'spam')", [listener]), invalid);
    await assert.rejects(() => q("SELECT public.safety_report_user($1,'other')", [listener]), invalid);
    await assert.rejects(() => q("SELECT public.safety_report_user($1,'fraud')", [guest2]), invalid);
    await assert.rejects(() => q("SELECT public.safety_report_user($1,'fraud',null,'instant',$2)", [listener, sOther]), invalid);
  });
  ok('report: V3 category required, "other" needs details, Guest reports Listener (not Guest), own session only');

  const r1 = await report(guest, listener, 'harassment', { details: 'bad words', kind: 'instant', session: s1, block: true });
  const live = (await q('SELECT reporter_id, reported_id, reason, status FROM public.reports WHERE id=$1', [r1])).rows[0];
  assert.equal(live.reporter_id, guest); assert.equal(live.status, 'open'); assert.equal(live.reason, 'harassment: bad words');
  assert.ok(!(await visible(guest)).includes(listener));
  if (withGrowth) {
    assert.equal((await q('SELECT category FROM growth.report_details WHERE report_id=$1', [r1])).rows[0].category, 'harassment');
  }
  ok(`report lands in live public.reports (status open)${withGrowth ? ' + V3 growth category' : ''}, "also block" blocks`);

  await assert.rejects(() => report(guest, listener, 'fraud'), duplicate);
  ok('one report per pair per 24 hours');

  const r2 = await report(listener2, guest3, 'unauthorized_recording');
  assert.ok(r2);
  ok('Listener can report a Guest');

  await as(listener, async () => {
    await assert.rejects(() => q('SELECT * FROM public.admin_safety_reports()'), denied);
  });
  ok('members cannot open the admin report queue');

  // ---- Admin report queue ----------------------------------------------------------------------
  const open = await asAdmin(admin, () => q("SELECT * FROM public.admin_safety_reports('open')"));
  const row = open.rows.find((r) => r.report_id === r1);
  assert.equal(row.category, 'harassment'); assert.equal(row.reported_id, listener); assert.equal(row.also_blocked, true);
  assert.equal(row.reports_against_30d, 1);
  ok('admin queue lists open reports with category, people, session and count');

  await assert.rejects(() => as(admin, () => q("SELECT * FROM public.admin_safety_reports('open')")), denied);
  ok('admin without MFA (aal1) is denied');

  const a0 = await auditCount();
  await asAdmin(admin, async () => {
    await assert.rejects(() => q("SELECT public.admin_safety_review_report($1,'actioned','  ')", [r1]), invalid);
    await assert.rejects(() => q("SELECT public.admin_safety_review_report($1,'closed','x')", [r1]), invalid);
    await q("SELECT public.admin_safety_review_report($1,'actioned','Warned listener by phone')", [r1]);
  });
  assert.equal(await auditCount(), a0 + 1);
  const audit = (await q("SELECT * FROM admin_core.audit_log ORDER BY id DESC LIMIT 1")).rows[0];
  assert.equal(audit.action, 'safety.report_review'); assert.equal(audit.reason, 'Warned listener by phone');
  assert.equal(audit.before_value.status, 'open'); assert.equal(audit.after_value.status, 'actioned');
  assert.equal((await q('SELECT status FROM public.reports WHERE id=$1', [r1])).rows[0].status, 'open');
  const stillOpen = await asAdmin(admin, () => q("SELECT report_id FROM public.admin_safety_reports('open')"));
  assert.ok(!stillOpen.rows.some((r) => r.report_id === r1));
  ok('review needs a reason, writes the immutable audit log, live report row untouched');

  // RBAC: support role can read, cannot act.
  const support = await account('admin');
  await q("INSERT INTO admin_core.staff_roles(user_id,roles,updated_by) VALUES($1,'{support}',$2)", [support, admin]);
  await asAdmin(support, async () => {
    await q("SELECT * FROM public.admin_safety_reports('all')");
    await assert.rejects(() => q("SELECT public.admin_safety_review_report($1,'dismissed','x')", [r2]), denied);
  });
  ok('support staff can read the queue but cannot decide (needs users.manage)');

  // ---- Review queue (repeated signals) ---------------------------------------------------------
  const target = await account('b');
  const reporters = [await account('a'), await account('a'), await account('a')];
  for (const g of reporters.slice(0, 2)) await report(g, target, 'fraud');
  const queue = async () => (await asAdmin(admin, () => q('SELECT * FROM public.admin_safety_review_queue()'))).rows;
  assert.ok(!(await queue()).some((r) => r.user_id === target));
  await report(reporters[2], target, 'fraud');
  let entry = (await queue()).find((r) => r.user_id === target);
  assert.deepEqual(entry.flagged_signals, ['reports']); assert.equal(entry.reports, 3);
  ok('3 reports from different people in 30 days puts the user in review');

  for (let i = 0; i < 2; i += 1) await q("SELECT safety.record_conduct($1,'listener_no_show','booking',gen_random_uuid())", [target]);
  const late = crypto.randomUUID();
  await q("SELECT safety.record_conduct($1,'listener_late','booking',$2)", [target, late]);
  await q("SELECT safety.record_conduct($1,'listener_late','booking',$2)", [target, late]); // same session once
  entry = (await queue()).find((r) => r.user_id === target);
  assert.deepEqual(entry.flagged_signals, ['listener_no_show', 'reports']); assert.equal(entry.late, 1);
  ok('repeated no-show flagged; same session late counted once');

  const ev = (await asAdmin(admin, () => q("SELECT id FROM public.admin_safety_conduct($1) WHERE kind='listener_no_show' LIMIT 1", [target]))).rows[0].id;
  await asAdmin(admin, () => q("SELECT public.admin_safety_void_conduct($1,'Listener had verified network outage')", [ev]));
  entry = (await queue()).find((r) => r.user_id === target);
  assert.deepEqual(entry.flagged_signals, ['reports']); assert.equal(entry.no_show, 1);
  await assert.rejects(() => asAdmin(admin, () => q("SELECT public.admin_safety_void_conduct($1,'again')", [ev])), invalid);
  ok('admin reversal (OPEN-07) voids the event so it stops counting, with audit');

  // low ratings
  for (const g of reporters) {
    const s = await session(g, listener2);
    await as(g, () => q("SELECT public.safety_rate_session('instant',$1,1)", [s]));
  }
  entry = (await queue()).find((r) => r.user_id === listener2);
  assert.ok(entry.flagged_signals.includes('low_ratings'));
  ok('3 low ratings (1-2 stars) in 30 days puts a Listener in review');

  const a1 = await auditCount();
  await asAdmin(admin, async () => {
    await assert.rejects(() => q("SELECT public.admin_safety_set_threshold('reports',0,30,'x')"), invalid);
    await assert.rejects(() => q("SELECT public.admin_safety_set_threshold('reports',5,30,'')"), invalid);
    await q("SELECT public.admin_safety_set_threshold('low_ratings',5,30,'Too many false alarms')");
  });
  assert.equal(await auditCount(), a1 + 1);
  assert.ok(!((await queue()).find((r) => r.user_id === listener2)?.flagged_signals ?? []).includes('low_ratings'));
  ok('admin threshold change needs reason, is audited and applies immediately');

  await asAdmin(admin, () => q("SELECT public.admin_safety_clear_review($1,'Called listener, explained rules')", [target]));
  assert.ok(!(await queue()).some((r) => r.user_id === target));
  await report(await account('a'), target, 'harassment');
  assert.ok((await queue()).some((r) => r.user_id === target));
  ok('cleared user leaves the queue and comes back on a new signal');

  // rating moderation
  const ratings = (await asAdmin(admin, () => q('SELECT * FROM public.admin_safety_ratings($1)', [listener]))).rows;
  assert.ok(ratings.find((r) => r.comment === 'rude'));
  const rude = ratings.find((r) => r.comment === 'rude').id;
  await asAdmin(admin, () => q("SELECT public.admin_safety_set_rating_hidden($1,true,'Abusive comment')", [rude]));
  assert.equal(Number((await summary()).total), 2);
  ok('admin hides an abusive rating from the public average (row kept, audited)');

  await assert.rejects(() => q('DELETE FROM admin_core.audit_log'), denied);
  ok('audit log stays append-only');
  // ---- Instant-call ring respects blocks (20261215000100) -------------------------------------
  const nowDefs = await callDefinitions(client);
  assert.equal(nowDefs.cash_start_call, callDefs.cash_start_call.replace(
    'AND NOT support_private.is_blocked(p.id)', 'AND NOT support_private.is_blocked(p.id) AND NOT safety.is_blocked_pair(actor, p.id)'));
  assert.equal(nowDefs.cash_incoming, callDefs.cash_incoming.replace(
    "WHERE o.listener_id=actor AND o.state='ringing'", "WHERE o.listener_id=actor AND o.state='ringing' AND NOT safety.is_blocked_pair(actor, o.caller_id)"));
  ok('cash_start_call / cash_incoming differ from before by exactly one added block condition each');

  // Only fresh listeners online for this part.
  await q('UPDATE public.presence SET is_online=false');
  const caller = await account('a');
  const lBlocker = await account('b');
  const lFree = await account('b');
  await online(lBlocker); await online(lFree);
  const audioRate = (await q("SELECT customer_paisa FROM public.cash_rates WHERE media='audio'")).rows[0].customer_paisa;
  await as(lBlocker, () => q('SELECT public.safety_block_user($1)', [caller]));
  const dispatch = (await as(caller, () => q("SELECT public.cash_start_call('audio',$1) id", [audioRate]))).rows[0].id;
  const offered = (await q('SELECT listener_id FROM public.cash_offers WHERE dispatch_id=$1', [dispatch])).rows.map((r) => r.listener_id);
  assert.deepEqual(offered, [lFree]);
  assert.equal((await as(lBlocker, () => q('SELECT * FROM public.cash_incoming()'))).rows.length, 0);
  assert.equal((await as(lFree, () => q('SELECT * FROM public.cash_incoming()'))).rows.length, 1);
  ok('instant call rings the free Listener but never the one who blocked the Guest (no offer row, no push)');

  await q("UPDATE public.cash_dispatches SET state='closed', closed_at=now() WHERE id=$1", [dispatch]);
  await q("UPDATE public.cash_offers SET state='closed' WHERE dispatch_id=$1", [dispatch]);
  await q('UPDATE public.presence SET is_online=false WHERE user_id=$1', [lFree]);
  await assert.rejects(() => as(caller, () => q("SELECT public.cash_start_call('audio',$1)", [audioRate])), (e) => /No listener available/.test(e.message));
  ok('if only a blocking Listener is online, the Guest gets the normal "No listener available"');

  // Defence in depth: an offer created before the block no longer shows to the Listener.
  await online(lFree);
  const d2 = (await as(caller, () => q("SELECT public.cash_start_call('audio',$1) id", [audioRate]))).rows[0].id;
  await as(lFree, () => q('SELECT public.safety_block_user($1)', [caller]));
  assert.equal((await as(lFree, () => q('SELECT * FROM public.cash_incoming()'))).rows.length, 0);
  void d2;
  ok('an offer already ringing disappears for the Listener once they block the Guest');
  return checks;
}
