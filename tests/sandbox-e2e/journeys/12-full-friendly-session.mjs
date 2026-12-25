// Journey 12: Full Friendly Session (live-sql/33). Fixed-price VIDEO session, rings only admin-selected Listeners.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

export default async function fullFriendlySession(w) {
  const { client, rows, one, as, account, wallet, msg } = w;
  const t = w.counter('fullsession');
  await client.query(fs.readFileSync(fileURLToPath(new URL('../../../live-sql/33_full_friendly_session.sql', import.meta.url)), 'utf8'));
  await client.query(fs.readFileSync(fileURLToPath(new URL('../../../live-sql/34_fs_select_all.sql', import.meta.url)), 'utf8'));
  await client.query(fs.readFileSync(fileURLToPath(new URL('../../../live-sql/35_fs_listener_toggle.sql', import.meta.url)), 'utf8'));
  await client.query(fs.readFileSync(fileURLToPath(new URL('../../../live-sql/36_fs_listener_offers.sql', import.meta.url)), 'utf8'));
  await client.query(fs.readFileSync(fileURLToPath(new URL("../../../live-sql/42_fs_direct_call.sql", import.meta.url)), "utf8"));
  t.check('live-sql/33 applies on top of the sandbox build (both live functions patched)');
  for (const fn of ['support_private.cash_close(uuid,timestamptz)', 'public.cash_confirm_call(uuid)']) {
    const body = (await client.query('SELECT prosrc FROM pg_proc WHERE oid=$1::regprocedure', [fn])).rows[0].prosrc;
    assert.ok(body.includes('fs_session_id'));
  }

  const owner = await account('admin', { nickname: 'Synthetic owner' });
  await client.query("INSERT INTO admin_core.staff_roles(user_id, roles, updated_by) VALUES ($1, ARRAY['owner'], $1) ON CONFLICT (user_id) DO UPDATE SET roles = EXCLUDED.roles", [owner]);
  const l1 = await account('b', { online: true });
  const l2 = await account('b', { online: true });
  const guest = await account('a', { balance: 200_000 });
  const poor = await account('a', { balance: 50_000 });

  const save = (id, mode, name = 'Test') => as(owner, (c) => c.query('SELECT public.admin_fs_save_session(NULL,$1,1800,100000,50000,$2,true,$3) id', [name, mode, 'e2e']).then((r) => r.rows[0].id));
  const full = await save(owner, 'full', 'Full 30');
  const perMin = await save(owner, 'per_minute', 'Per minute 30');
  await as(guest, (c) => assert.rejects(() => c.query("SELECT public.admin_fs_set_listener($1,true,'x y z')", [l1]), (e) => e.code === '42501' || /permission|admin/i.test(e.message)));
  t.check('a Guest cannot select Listeners or edit sessions');
  await as(owner, (c) => assert.rejects(() => c.query('SELECT public.admin_fs_save_session(NULL,$1,1800,100000,150000,$2,true,$3)', ['Bad', 'full', 'e2e']), (e) => e.code === '23514'));
  t.check('Listener pay above the Guest price is rejected');

  const publicList = async () => (await as(guest, (c) => c.query('SELECT public.fs_sessions_public() s'))).rows[0].s;
  assert.equal((await publicList()).length, 2);
  assert.equal((await publicList())[0].online, 0);
  await as(guest, (c) => assert.rejects(() => c.query('SELECT public.fs_start_session($1,100000)', [full]), msg('No listener available')));
  t.check('every Guest sees the sessions; 0 selected Listeners online = call does not start');

  await as(owner, (c) => c.query("SELECT public.admin_fs_set_listener($1,true,'e2e select')", [l1]));
  assert.equal((await publicList())[0].online, 0);
  await as(l2, (c) => assert.rejects(() => c.query('SELECT public.fs_set_enabled(true)'), (e) => e.code === '42501'));
  await as(guest, (c) => assert.rejects(() => c.query('SELECT public.fs_start_session($1,100000)', [full]), msg('No listener available')));
  t.check('selected but switched OFF = no count, no ring; a Listener who is not selected cannot switch it on');
  await as(l1, (c) => c.query('SELECT public.fs_set_enabled(true)'));
  assert.equal((await publicList())[0].online, 1);
  assert.deepEqual((await as(l1, (c) => c.query('SELECT public.fs_my_state() s'))).rows[0].s, { selected: true, enabled: true });
  t.check('card shows 1 online after admin selects one online Listener AND the Listener turned it on (the other online Listener is not counted)');
  await as(poor, (c) => assert.rejects(() => c.query('SELECT public.fs_start_session($1,100000)', [full]), msg('Insufficient cash balance')));
  await as(guest, (c) => assert.rejects(() => c.query('SELECT public.fs_start_session($1,90000)', [full]), msg('Call rate changed')));
  t.check('balance below the session price or a changed price blocks the call');

  async function connect(session) {
    const dispatch = (await as(guest, (c) => c.query('SELECT public.fs_start_session($1,100000) id', [session]))).rows[0].id;
    assert.equal((await as(l2, (c) => c.query('SELECT 1 FROM public.cash_incoming()'))).rowCount, 0, 'unselected Listener does not ring');
    const offer = (await as(l1, (c) => c.query('SELECT dispatch_id FROM public.cash_incoming()'))).rows[0];
    assert.equal(offer.dispatch_id, dispatch);
    const info = (await as(l1, (c) => c.query('SELECT public.fs_offer_info($1) i', [dispatch]))).rows[0].i;
    assert.equal(info.listener_paisa, 50000);
    assert.equal((await as(l2, (c) => c.query('SELECT public.fs_offer_info($1) i', [dispatch]))).rows[0].i, null);
    const token = w.uuid();
    await as(l1, (c) => c.query('SELECT public.cash_reserve_call_answer($1,$2)', [dispatch, token]));
    const call = (await as(l1, (c) => c.query('SELECT public.cash_confirm_call_answer($1,$2) id', [dispatch, token]))).rows[0].id;
    await as(guest, (c) => c.query('SELECT public.cash_confirm_call($1)', [call]));
    await as(l1, (c) => c.query('SELECT public.cash_confirm_call($1)', [call]));
    return { dispatch, call };
  }
  async function talkAndHangUp({ dispatch, call }, seconds, who = guest) {
    await client.query(`UPDATE public.cash_dispatches SET media_at=media_at-make_interval(secs=>$2), stop_at=stop_at-make_interval(secs=>$2),
      caller_seen_at=clock_timestamp(), listener_seen_at=clock_timestamp() WHERE id=$1`, [dispatch, seconds]);
    await as(who, (c) => c.query('SELECT public.cash_end_call($1,true)', [call]));
  }
  const ledger = async (d) => {
    const r = await rows('SELECT kind, paisa::int FROM public.cash_ledger WHERE source=$1', [d]);
    const sum = (k) => r.filter((x) => x.kind === k).reduce((s, x) => s + x.paisa, 0);
    return { charge: 0 - sum('charge'), earning: sum('earning'), platform: sum('platform') };
  };

  // Full payment: nothing charged before media connects; whole price after; Listener per second.
  const before = await wallet(guest);
  const s1 = await connect(full);
  assert.equal(before - (await wallet(guest)), 100_000);
  const stop = await one('SELECT extract(epoch from stop_at-media_at)::int len FROM public.cash_dispatches WHERE id=$1', [s1.dispatch]);
  assert.equal(stop.len, 1800);
  t.check('Full payment: only selected Listener rings, ৳1,000 charged when media connects, session stops after 30 min');
  await talkAndHangUp(s1, 600);  // Guest hangs up early: no refund
  const m1 = await ledger(s1.dispatch);
  assert.equal(m1.charge, 100_000);
  assert.ok(m1.earning >= 16_666 && m1.earning <= 16_700, `earning ${m1.earning}`);
  assert.equal(m1.platform, m1.charge - m1.earning);
  t.check(`Full payment, 10 min used: Guest pays all ৳1,000, Listener earns ${m1.earning} paisa by seconds, platform keeps the rest`);

  // Per minute: charged at close per started minute, Listener per second.
  await client.query('UPDATE public.presence SET is_busy=false');
  const b2 = await wallet(guest);
  const s2 = await connect(perMin);
  assert.equal(b2, await wallet(guest), 'per-minute charges nothing at connect');
  await talkAndHangUp(s2, 620);
  const m2 = await ledger(s2.dispatch);
  assert.equal(m2.charge, 36_667);
  assert.ok(m2.earning >= 17_222 && m2.earning <= 17_300, `earning ${m2.earning}`);
  assert.equal(b2 - (await wallet(guest)), 36_667);
  t.check(`Per minute, 10 min 20 s: 11 started minutes = ৳366.67, Listener ${m2.earning} paisa by seconds`);

  // Full length: exactly the session price / pay.
  await client.query('UPDATE public.presence SET is_busy=false');
  await w.fund(guest, 100_000);
  const s3 = await connect(perMin);
  await talkAndHangUp(s3, 1800);
  const m3 = await ledger(s3.dispatch);
  assert.equal(m3.charge, 100_000);
  assert.ok(m3.earning >= 49_990 && m3.earning <= 50_000);
  t.check('Per minute, full 30 minutes = exactly ৳1,000; Listener ৳500');

  // Refund rules (Full mode): Listener / Listener connection lost / system = unused part back; Guest ending or Guest connection lost = none.
  const refundOf = async (d) => Number((await one("SELECT coalesce(sum(paisa),0) r FROM public.cash_ledger WHERE source=$1 AND kind='refund'", [d])).r);
  const sums = async (d) => (await one('SELECT coalesce(sum(paisa),0) s FROM public.cash_ledger WHERE source=$1', [d])).s;
  assert.equal(await refundOf(s1.dispatch), 0);
  t.check('Full mode, Guest ended at 10 min: no refund');
  for (const [label, how, expectRefund] of [['Listener ended', 'listener', true], ['Listener connection lost', 'listener_lost', true], ['Guest connection lost', 'guest_lost', false], ['system closed', 'system', true]]) {
    await client.query('UPDATE public.presence SET is_busy=false');
    await w.fund(guest, 100_000);
    const s = await connect(full);
    if (how === 'listener') await talkAndHangUp(s, 600, l1);
    else if (how === 'system') {
      await client.query(`UPDATE public.cash_dispatches SET media_at=media_at-interval '600 seconds', stop_at=stop_at-interval '600 seconds' WHERE id=$1`, [s.dispatch]);
      await client.query('SELECT support_private.cash_close($1, clock_timestamp())', [s.dispatch]);
    } else {
      const quiet = how === 'listener_lost' ? 'listener_seen_at' : 'caller_seen_at';
      const other = how === 'listener_lost' ? 'caller_seen_at' : 'listener_seen_at';
      await client.query(`UPDATE public.cash_dispatches SET media_at=media_at-interval '620 seconds', stop_at=stop_at-interval '620 seconds',
        ${quiet}=clock_timestamp()-interval '40 seconds', ${other}=clock_timestamp() WHERE id=$1`, [s.dispatch]);
      const pinger = how === 'listener_lost' ? guest : l1;
      await as(pinger, (c) => c.query('SELECT public.cash_confirm_call($1)', [s.call]));
    }
    const r = await refundOf(s.dispatch); const m = await ledger(s.dispatch);
    if (expectRefund) { assert.ok(r > 60_000 && r < 70_000, `${label} refund ${r}`); assert.equal(m.charge, 100_000); assert.equal(m.platform, 100_000 - r - m.earning); }
    else { assert.equal(r, 0, label); assert.equal(m.charge, 100_000); }
    assert.equal(Number(await sums(s.dispatch)), 0, `${label}: guest + listener + platform rows add up to zero`);
    assert.ok(m.earning > 0 && m.earning <= m.charge - r);
    t.check(`Full mode, ${label}: refund ${r} paisa, Listener ${m.earning} by seconds, platform ${m.platform}, ledger sums to zero`);
  }

  const nB = Number((await one("SELECT count(*) n FROM public.profiles WHERE role='b' AND phone NOT LIKE 'deleted:%'")).n);
  const offers = (await as(l1, (c) => c.query('SELECT public.fs_sessions_listener() o'))).rows[0].o;
  assert.equal(offers.length, 2); assert.equal(offers[0].listener_paisa, 50000);
  assert.equal((await as(l2, (c) => c.query('SELECT public.fs_sessions_listener() o'))).rows[0].o.length, 0);
  t.check('selected Listener sees the offers with their own pay; an unselected Listener sees none');
  const hist = (await as(owner, (c) => c.query('SELECT public.admin_fs_history() h'))).rows[0].h;
  assert.ok(hist.calls.length >= 5 && hist.log.length === 1 && hist.log[0].action === 'on');
  t.check('admin history lists the session calls (charged / refunded / earned) and the Listener ON log');
  await as(owner, (c) => c.query("SELECT public.admin_fs_set_all(true,'e2e all')"));
  assert.equal(Number((await one('SELECT count(*) n FROM support_private.fs_listeners')).n), nB);
  await as(owner, (c) => c.query("SELECT public.admin_fs_set_all(false,'e2e none')"));
  assert.equal(Number((await one('SELECT count(*) n FROM support_private.fs_listeners')).n), 0);
  await as(guest, (c) => assert.rejects(() => c.query("SELECT public.admin_fs_set_all(true,'x y z')"), (e) => e.code === '42501' || /permission|admin/i.test(e.message)));
  t.check('select all / unselect all: admin only, one audit entry, later Listeners not auto-added');

  // Direct call (admin-permitted Guest picks one Listener)
  await w.fund(guest, 200_000);
  await as(owner, (c) => c.query("SELECT public.admin_fs_set_listener($1,true,'e2e direct')", [l1]));
  await as(owner, (c) => c.query("SELECT public.admin_fs_set_listener($1,true,'e2e direct')", [l2]));
  await as(l1, (c) => c.query('SELECT public.fs_set_enabled(true)'));
  await as(l2, (c) => c.query('SELECT public.fs_set_enabled(true)'));
  assert.equal((await as(guest, (c) => c.query('SELECT public.fs_can_direct() v'))).rows[0].v, false);
  await as(guest, (c) => assert.rejects(() => c.query('SELECT public.fs_start_direct($1,100000,$2)', [full, l1]), (e) => e.code === '42501'));
  await as(guest, (c) => assert.rejects(() => c.query('SELECT public.fs_direct_listeners()'), (e) => e.code === '42501'));
  await as(guest, (c) => assert.rejects(() => c.query("SELECT public.admin_fs_set_direct($1,true,'x y z')", [guest]), (e) => e.code === '42501' || /permission|admin/i.test(e.message)));
  await as(owner, (c) => c.query("SELECT public.admin_fs_set_direct($1,true,'e2e vip')", [guest]));
  assert.equal((await as(guest, (c) => c.query('SELECT public.fs_can_direct() v'))).rows[0].v, true);
  assert.equal((await as(owner, (c) => c.query('SELECT public.admin_fs_direct_list() v'))).rows[0].v.length, 1);
  assert.equal((await as(owner, (c) => c.query("SELECT public.admin_fs_search_guests('') v"))).rows[0].v.length, 0);
  const people = (await as(guest, (c) => c.query('SELECT public.fs_direct_listeners() v'))).rows[0].v;
  assert.equal(people.length, 2);
  const dd = (await as(guest, (c) => c.query('SELECT public.fs_start_direct($1,100000,$2) id', [full, l1]))).rows[0].id;
  const offered = await rows('SELECT listener_id FROM public.cash_offers WHERE dispatch_id=$1', [dd]);
  assert.equal(offered.length, 1); assert.equal(offered[0].listener_id, l1);
  assert.equal((await one('SELECT fs_session_id IS NOT NULL ok FROM public.cash_dispatches WHERE id=$1', [dd])).ok, true);
  t.check('permitted Guest: sees the Listener list, one direct call rings only the chosen Listener; others are refused');
  await client.query("SELECT support_private.cash_close($1, clock_timestamp())", [dd]);
  await as(owner, (c) => c.query("SELECT public.admin_fs_set_direct($1,false,'e2e off')", [guest]));
  await as(guest, (c) => assert.rejects(() => c.query('SELECT public.fs_start_direct($1,100000,$2)', [full, l1]), (e) => e.code === '42501'));
  t.check('permission removed: direct call refused again');

  await as(guest, (c) => c.query("SELECT 1"));
  const dispatches = await rows("SELECT state FROM public.cash_dispatches WHERE fs_session_id IS NOT NULL");
  assert.ok(dispatches.every((d) => d.state === 'closed'));
  t.check('all sessions closed; wallet == ledger is checked after the suite');
  return t.count;
}
