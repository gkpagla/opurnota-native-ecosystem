// Journey 15: Full Friendly switch is independent of audio / video (live-sql/64). Runs after journey 12 (33-36 are applied there).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

export default async function fsIndependentSwitch(w) {
  const { client, rows, one, as, account } = w;
  const t = w.counter('fsswitch');
  const sql = (f) => fs.readFileSync(fileURLToPath(new URL(`../../../live-sql/${f}`, import.meta.url)), 'utf8');
  await client.query(sql('64_fs_independent_switch.sql'));
  await client.query(sql('64_fs_independent_switch.sql')); // applying twice is harmless
  for (const fn of ['public.cash_incoming()', 'public.cash_answer_call(uuid,boolean)', 'public.cash_reserve_call_answer(uuid,uuid,boolean)']) {
    const body = (await client.query('SELECT prosrc FROM pg_proc WHERE oid=$1::regprocedure', [fn])).rows[0].prosrc;
    assert.ok(body.includes('fs_session_id') && body.includes('fs_listeners'), fn);
  }
  t.check('live-sql/64 applies (3 live functions patched from their current text, twice is harmless)');

  const sess = (await one("INSERT INTO support_private.fs_sessions(name,seconds,guest_paisa,listener_paisa,charge_mode) VALUES ('Switch test',1800,100000,50000,'full') RETURNING id")).id;
  const guest = await account('a', { balance: 500_000 });
  const owner = await account('admin', { nickname: 'Synthetic owner' });
  await client.query("INSERT INTO admin_core.staff_roles(user_id, roles, updated_by) VALUES ($1, ARRAY['owner'], $1) ON CONFLICT (user_id) DO UPDATE SET roles = EXCLUDED.roles", [owner]);

  // A Listener the way the app sets her: is_online = audio OR video OR friendly; accepts flags = the audio / video switches.
  async function listener(audio, video, friendly) {
    const id = await account('b', { online: audio || video || friendly, audio, video });
    await client.query('INSERT INTO support_private.fs_listeners(user_id, enabled) VALUES ($1,$2)', [id, friendly]);
    await client.query('UPDATE public.presence SET last_seen = now() WHERE user_id=$1', [id]);
    return id;
  }
  const combos = [];
  for (const audio of [false, true]) for (const video of [false, true]) for (const friendly of [false, true]) combos.push([audio, video, friendly]);

  let checks = 0;
  for (const [audio, video, friendly] of combos) {
    const label = `audio ${audio ? 'ON' : 'off'} / video ${video ? 'ON' : 'off'} / friendly ${friendly ? 'ON' : 'off'}`;
    const want = { audio, video, friendly };
    for (const kind of ['audio', 'video', 'friendly']) {
      const l = await listener(audio, video, friendly);
      const g = await account('a', { balance: 500_000 });
      const d = (await one(
        `INSERT INTO public.cash_dispatches(caller_id, media, customer_paisa, listener_paisa, fs_session_id, fs_name, fs_mode, fs_seconds, fs_guest_paisa, fs_listener_paisa)
         VALUES ($1,$2,1000,500,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [g, kind === 'audio' ? 'audio' : 'video', kind === 'friendly' ? sess : null, kind === 'friendly' ? 'Switch test' : null,
          kind === 'friendly' ? 'full' : null, kind === 'friendly' ? 1800 : null, kind === 'friendly' ? 100000 : null, kind === 'friendly' ? 50000 : null])).id;
      await client.query("INSERT INTO public.cash_offers(dispatch_id, listener_id, caller_id, media, expires_at) VALUES ($1,$2,$3,$4, now() + interval '60 seconds')", [d, l, g, kind === 'audio' ? 'audio' : 'video']);
      const inc = (await as(l, (c) => c.query('SELECT dispatch_id FROM public.cash_incoming()'))).rowCount;
      const token = w.uuid();
      const res = (await as(l, (c) => c.query('SELECT public.cash_reserve_call_answer($1,$2) r', [d, token]))).rows[0].r;
      assert.equal(inc === 1, want[kind], `${label}: ${kind} call visible in cash_incoming`);
      assert.equal(res === 'reserved', want[kind], `${label}: ${kind} call reserve (${res})`);
      const call = (await as(l, (c) => c.query('SELECT public.cash_confirm_call_answer($1,$2) id', [d, token]))).rows[0].id;
      assert.equal(call !== null, want[kind], `${label}: ${kind} call answer`);
      checks++;
    }
    // Real call paths: who rings.
    const ringsFor = async (start) => {
      const l = await listener(audio, video, friendly);
      // only this Listener is reachable: make every other Listener unreachable for this probe
      await client.query('UPDATE public.presence SET is_busy = true WHERE user_id <> $1 AND user_id IN (SELECT id FROM public.profiles WHERE role = $2)', [l, 'b']);
      let d = null;
      const g = await account('a', { balance: 500_000 });
      try { d = (await as(g, (c) => c.query(start))).rows[0].id; } catch (e) { if (!/No listener available/.test(e.message)) throw e; }
      let got = false;
      if (d) { got = (await rows('SELECT 1 FROM public.cash_offers WHERE dispatch_id=$1 AND listener_id=$2', [d, l])).length === 1; await client.query("SELECT support_private.cash_close($1, clock_timestamp())", [d]); }
      await client.query('UPDATE public.presence SET is_busy = false WHERE user_id IN (SELECT id FROM public.profiles WHERE role = $1)', ['b']);
      return got;
    };
    const rate = async (m) => Number((await one('SELECT customer_paisa p FROM public.cash_rates WHERE media=$1', [m])).p);
    assert.equal(await ringsFor(`SELECT public.cash_start_call('audio', ${await rate('audio')}) id`), audio, `${label}: audio call rings`);
    assert.equal(await ringsFor(`SELECT public.cash_start_call('video', ${await rate('video')}) id`), video, `${label}: video call rings`);
    assert.equal(await ringsFor(`SELECT public.fs_start_session('${sess}', 100000) id`), friendly, `${label}: friendly call rings`);
    // Lists: Guest audio / video list and the friendly count.
    const l = await listener(audio, video, friendly);
    const g2 = await account('a', { balance: 1 });
    const list = (await as(g2, (c) => c.query('SELECT id, accepts_audio a, accepts_video v FROM public.safety_online_listeners_by_media()'))).rows.find((r) => r.id === l);
    assert.equal(Boolean(list && list.a), audio, `${label}: in the audio list`);
    assert.equal(Boolean(list && list.v), video, `${label}: in the video list`);
    const fsIn = (await client.query('SELECT 1 FROM support_private.fs_online_listeners(NULL) x WHERE x = $1', [l])).rowCount === 1;
    assert.equal(fsIn, friendly, `${label}: in the friendly list`);
    t.check(`${label}: answer, ring and lists follow each switch on its own`);
  }
  assert.equal(checks, 24);

  // Not changed: an offline Listener stays offline (SQL never touches presence); busy and break still block friendly.
  const off = await listener(false, false, false);
  await client.query('INSERT INTO support_private.fs_listeners(user_id, enabled) VALUES ($1, true) ON CONFLICT (user_id) DO UPDATE SET enabled = true', [off]);
  assert.equal(Number((await one('SELECT count(*) n FROM public.presence WHERE user_id=$1 AND is_online', [off])).n), 0);
  assert.equal((await client.query('SELECT 1 FROM support_private.fs_online_listeners(NULL) x WHERE x = $1', [off])).rowCount, 0);
  t.check('Friendly ON but offline = still offline (presence untouched)');
  const busy = await listener(false, false, true);
  await client.query('UPDATE public.presence SET is_busy = true WHERE user_id=$1', [busy]);
  assert.equal((await client.query('SELECT 1 FROM support_private.fs_online_listeners(NULL) x WHERE x = $1', [busy])).rowCount, 0);
  t.check('busy Listener gets no friendly call');
  // Rollback file puts the old rule back (Friendly needs video), and applying 64 again restores the new rule.
  await client.query(sql('64_fs_independent_switch_rollback.sql'));
  const fOnly = await listener(false, false, true);
  const fVideo = await listener(false, true, true);
  const inFs = async (id) => (await client.query('SELECT 1 FROM support_private.fs_online_listeners(NULL) x WHERE x = $1', [id])).rowCount === 1;
  assert.equal(await inFs(fOnly), false); assert.equal(await inFs(fVideo), true);
  await client.query(sql('64_fs_independent_switch.sql'));
  assert.equal(await inFs(fOnly), true); assert.equal(await inFs(fVideo), true);
  t.check('rollback restores the old rule (Friendly needs video); applying 64 again restores the new one');
  return t.count;
}
