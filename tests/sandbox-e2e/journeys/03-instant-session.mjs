// Journey 3: instant session from "call" to receipt, through the live RPCs, compared with what the app shows.
// Guest: started-minute billing. Listener: paid per connected second. Free daily minute. Balance cap.
// The app's preview (shared-core live-call) must match the server ledger to the paisa.
import assert from 'node:assert/strict';
import {
  canStartCall, maxCallSeconds, estimateChargePaisa, isLowBalance, previewSettlement, connectedSeconds,
} from '@opurnota/shared-core';

const iso = (col) => `to_char(${col} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

export default async function instantSession(w) {
  const { client, rows, one, as, account, wallet, rate, useFreeAllowance, msg, code } = w;
  const t = w.counter('instant');
  const audio = await rate('audio');
  const video = await rate('video');

  /** Ring -> answer -> both sides ready. Returns ids and the dispatch row. */
  async function connect(guest, listener, media, r) {
    const dispatch = (await as(guest, (c) => c.query('SELECT public.cash_start_call($1,$2) id', [media, r.customer_paisa]))).rows[0].id;
    const offer = (await as(listener, (c) => c.query('SELECT dispatch_id FROM public.cash_incoming()'))).rows[0];
    assert.equal(offer?.dispatch_id, dispatch, 'listener phone rings with this session');
    // Same order as the native CallProvider: reserve the answer with a token, then confirm it.
    const token = w.uuid();
    const reserved = (await as(listener, (c) => c.query('SELECT public.cash_reserve_call_answer($1,$2) r', [dispatch, token]))).rows[0].r;
    assert.equal(reserved, 'reserved');
    const call = (await as(listener, (c) => c.query('SELECT public.cash_confirm_call_answer($1,$2) id', [dispatch, token]))).rows[0].id;
    assert.ok(call, 'listener answered');
    const stopFromCaller = (await as(guest, (c) => c.query('SELECT public.cash_confirm_call($1) s', [call]))).rows[0].s;
    assert.equal(stopFromCaller, null, 'media waits for both sides');
    await as(listener, (c) => c.query('SELECT public.cash_confirm_call($1)', [call]));
    return { dispatch, call };
  }

  /** Pretend the media has been flowing for `seconds`, then the given side hangs up. */
  async function talkAndHangUp(who, { dispatch, call }, seconds) {
    await client.query(`UPDATE public.cash_dispatches SET media_at = media_at - make_interval(secs => $2), stop_at = stop_at - make_interval(secs => $2),
      caller_seen_at = clock_timestamp(), listener_seen_at = clock_timestamp() WHERE id=$1`, [dispatch, seconds]);
    await as(who, (c) => c.query('SELECT public.cash_end_call($1,true)', [call]));
    return one(`SELECT ${iso('media_at')} media_at, ${iso('stop_at')} stop_at, ${iso('closed_at')} closed_at, free_seconds, paid_seconds, state FROM public.cash_dispatches WHERE id=$1`, [dispatch]);
  }

  const ledger = async (dispatch) => {
    const r = await rows('SELECT kind, paisa::int FROM public.cash_ledger WHERE source=$1', [dispatch]);
    const sum = (k) => r.filter((x) => x.kind === k).reduce((s, x) => s + x.paisa, 0);
    return { charge: 0 - sum('charge'), earning: sum('earning'), platform: sum('platform'), rows: r.length };
  };

  // --- 1. Paid audio session, 61..75 seconds: 2 started minutes, per-second earning ------------------
  const guest = await account('a', { balance: 1_000 });
  const listener = await account('b', { online: true });
  await useFreeAllowance(guest);
  const balance = await wallet(guest);
  assert.equal(canStartCall(0, balance, audio.customer_paisa), true);
  assert.equal(estimateChargePaisa(75, 0, audio.customer_paisa), 2 * audio.customer_paisa);
  t.check('app: Guest can start, estimate for 75 s shows 2 started minutes before the call');

  const s1 = await connect(guest, listener, 'audio', audio);
  t.check('Guest calls, Listener phone rings, Listener answers, both sides connect');
  const live = await one(`SELECT ${iso('media_at')} media_at, ${iso('stop_at')} stop_at, free_seconds FROM public.cash_dispatches WHERE id=$1`, [s1.dispatch]);
  const stopSeconds = (Date.parse(live.stop_at) - Date.parse(live.media_at)) / 1000;
  assert.equal(Math.round(stopSeconds), maxCallSeconds(0, balance, audio.customer_paisa));
  t.check(`server stop time = app max session length (${maxCallSeconds(0, balance, audio.customer_paisa)} s for ৳${balance / 100})`);
  assert.equal(isLowBalance(Date.parse(live.stop_at), Date.parse(live.media_at) + 61_000), true);
  assert.equal(isLowBalance(Date.parse(live.stop_at), Date.parse(live.media_at) + 30_000), false);
  t.check('low-balance warning appears in the last minute only');

  await as(guest, (c) => assert.rejects(() => c.query('SELECT public.cash_start_call($1,$2)', ['audio', audio.customer_paisa]), msg('A call is already active')));
  t.check('Guest cannot start a second session while one is live');

  const closed1 = await talkAndHangUp(guest, s1, 75);
  const secs1 = connectedSeconds(closed1);
  const preview1 = previewSettlement({ elapsedSeconds: secs1, freeSeconds: 0, balancePaisa: balance, customerPaisa: audio.customer_paisa, listenerPaisa: audio.listener_paisa });
  const money1 = await ledger(s1.dispatch);
  assert.ok(secs1 >= 75 && secs1 <= 77, `connected ${secs1}s`);
  assert.equal(money1.charge, preview1.chargePaisa);
  assert.equal(money1.charge, 2 * audio.customer_paisa);
  assert.equal(money1.earning, preview1.earningPaisa);
  assert.equal(money1.earning, Math.floor((secs1 * audio.listener_paisa + 30) / 60));
  assert.equal(money1.platform, money1.charge - money1.earning);
  t.check(`Guest hangs up after ${secs1} s: charged 2 started minutes (৳${money1.charge / 100}), Listener paid for ${secs1} s (${money1.earning} paisa), app receipt matches`);
  assert.equal(await wallet(guest), balance - money1.charge);
  assert.equal((await one('SELECT is_busy FROM public.presence WHERE user_id=$1', [listener])).is_busy, false);
  t.check('wallet debited once and Listener is free again');
  await as(guest, (c) => c.query('SELECT public.cash_end_call($1,true)', [s1.call]));
  assert.equal((await ledger(s1.dispatch)).rows, 3);
  t.check('ending twice does not charge twice');

  // --- 1b. Listener declines: Guest pays nothing ------------------------------------------------------
  const declined = await account('a', { balance: 2_000 });
  await useFreeAllowance(declined);
  const dd = (await as(declined, (c) => c.query('SELECT public.cash_start_call($1,$2) id', ['audio', audio.customer_paisa]))).rows[0].id;
  assert.equal((await as(listener, (c) => c.query('SELECT public.cash_answer_call($1,false) id', [dd]))).rows[0].id, null);
  assert.equal((await one('SELECT state FROM public.cash_dispatches WHERE id=$1', [dd])).state, 'closed');
  assert.equal(await wallet(declined), 2_000);
  t.check('Listener declines: the request closes and the Guest is not charged');
  const wrongToken = await account('a', { balance: 2_000 });
  await useFreeAllowance(wrongToken);
  const dw = (await as(wrongToken, (c) => c.query('SELECT public.cash_start_call($1,$2) id', ['audio', audio.customer_paisa]))).rows[0].id;
  await as(listener, (c) => c.query('SELECT public.cash_reserve_call_answer($1,$2)', [dw, w.uuid()]));
  assert.equal((await as(listener, (c) => c.query('SELECT public.cash_confirm_call_answer($1,$2) id', [dw, w.uuid()]))).rows[0].id, null);
  await as(wrongToken, (c) => c.query('SELECT public.cash_end_call($1,false)', [dw]));
  assert.equal(await wallet(wrongToken), 2_000);
  t.check('an answer with a stale/wrong token does not connect; Guest cancels before answer and pays nothing');

  // --- 2. Guest has 0 balance left: cannot call, app agrees ------------------------------------------
  assert.equal(await wallet(guest), 0);
  assert.equal(canStartCall(0, 0, audio.customer_paisa), false);
  await as(guest, (c) => assert.rejects(() => c.query('SELECT public.cash_start_call($1,$2)', ['audio', audio.customer_paisa]), msg('Insufficient cash balance')));
  t.check('empty wallet and no free time: app and server both refuse the call');

  // --- 3. Balance cap: talk past the stop time, charge stops at what the wallet covers -------------
  const capped = await account('a', { balance: 700 });
  await useFreeAllowance(capped);
  const s3 = await connect(capped, listener, 'audio', audio);
  const closed3 = await talkAndHangUp(listener, s3, 200);
  const money3 = await ledger(s3.dispatch);
  assert.equal(connectedSeconds(closed3), 60);
  assert.equal(money3.charge, audio.customer_paisa);
  assert.equal(money3.earning, audio.listener_paisa);
  assert.equal(await wallet(capped), 200);
  t.check('session stops at the paid limit (৳7 covers 1 minute): charge ৳5, wallet never negative');
  t.check('Listener can end the session; billing is the same');

  // --- 4. Free daily minute, video ------------------------------------------------------------------
  const fresh = await account('a');
  const videoListener = await account('b', { online: true, audio: false, video: true });
  assert.equal(canStartCall(60, 0, video.customer_paisa), true);
  const s4 = await connect(fresh, videoListener, 'video', video);
  const closed4 = await talkAndHangUp(fresh, s4, 45);
  const secs4 = connectedSeconds(closed4);
  const money4 = await ledger(s4.dispatch);
  assert.equal(closed4.free_seconds, 60);
  assert.equal(money4.charge, 0);
  assert.equal(money4.earning, Math.floor((secs4 * video.listener_paisa + 30) / 60));
  assert.equal(money4.platform, -money4.earning);
  t.check(`free daily minute: ${secs4} s video costs the Guest nothing, Listener still earns (platform pays)`);
  await as(fresh, (c) => assert.rejects(() => c.query('SELECT public.cash_start_call($1,$2)', ['video', video.customer_paisa]), msg('Insufficient cash balance')));
  t.check('free minute is once per Dhaka day: second free call refused');

  // --- 5. Guards --------------------------------------------------------------------------------------
  const g5 = await account('a', { balance: 5_000 });
  await as(g5, (c) => assert.rejects(() => c.query('SELECT public.cash_start_call($1,$2)', ['audio', audio.customer_paisa + 1]), msg('Call rate changed')));
  t.check('if Admin changed the rate after the app showed it, the call is refused (rate shown = rate charged)');
  await as(listener, (c) => assert.rejects(() => c.query('SELECT public.cash_start_call($1,$2)', ['audio', audio.customer_paisa]), code('42501')));
  t.check('a Listener account cannot place a Guest call');
  await client.query("INSERT INTO public.support_threads(user_id,nickname,blocked) VALUES($1,'blocked synthetic',true)", [g5]);
  await as(g5, (c) => assert.rejects(() => c.query('SELECT public.cash_start_call($1,$2)', ['audio', audio.customer_paisa]), code('42501')));
  t.check('a suspended/blocked Guest cannot call');

  // Listener on Break (V3 D3) is not rung.
  const g6 = await account('a', { balance: 5_000 });
  await client.query('UPDATE public.presence SET is_online=false');
  const breaker = await account('b', { online: true });
  await as(breaker, (c) => c.query('SELECT public.v3_set_break(true,15)'));
  await as(g6, (c) => assert.rejects(() => c.query('SELECT public.cash_start_call($1,$2)', ['audio', audio.customer_paisa]), msg('No listener available')));
  await as(breaker, (c) => c.query('SELECT public.v3_set_break(false)'));
  t.check('a Listener on Break is not rung');

  // Guest blocked this Listener (safety): the Listener is not rung; after unblock it is.
  const g7 = await account('a', { balance: 5_000 });
  await useFreeAllowance(g7);
  await client.query('UPDATE public.presence SET is_online=false');
  const blockedListener = await account('b', { online: true });
  await as(g7, (c) => c.query('SELECT public.safety_block_user($1)', [blockedListener]));
  await as(g7, (c) => assert.rejects(() => c.query('SELECT public.cash_start_call($1,$2)', ['audio', audio.customer_paisa]), msg('No listener available')));
  await as(g7, (c) => c.query('SELECT public.safety_unblock_user($1)', [blockedListener]));
  const d7 = (await as(g7, (c) => c.query('SELECT public.cash_start_call($1,$2) id', ['audio', audio.customer_paisa]))).rows[0].id;
  assert.equal((await as(blockedListener, (c) => c.query('SELECT dispatch_id FROM public.cash_incoming()'))).rows[0]?.dispatch_id, d7);
  await as(g7, (c) => c.query('SELECT public.cash_end_call($1,false)', [d7]));
  t.check('a Listener the Guest blocked is not rung; after unblock the ring works again');

  // Other users cannot read this session's money rows.
  await as(g6, async (c) => assert.equal((await c.query('SELECT id FROM public.cash_ledger WHERE source=$1', [s1.dispatch])).rows.length, 0));
  t.check("one Guest cannot see another Guest's session ledger");
  return t.count;
}
