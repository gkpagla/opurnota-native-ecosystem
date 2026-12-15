// Journey 11: separate audio / video call blocks (20261218000100_call_block_media.sql, GK 2026-12-15).
// Audio block stops audio only (instant ring, audio booking); video block stops video only; old blocks = both.
import assert from 'node:assert/strict';

const M = 60_000;
const T0 = Date.parse('2026-12-20T03:00:00Z');
const iso = (ms) => new Date(ms).toISOString();

export default async function callBlocks(w) {
  const { client, account, as, one, rows, msg, code } = w;
  const t = w.counter('call-blocks');
  const audio = await w.rate('audio');
  const video = await w.rate('video');
  const q = (who, sql, params = []) => as(who, (c) => c.query(sql, params));

  // Instant calls ----------------------------------------------------------------------------------------
  const g = await account('a', { balance: 50_000 });
  await w.useFreeAllowance(g);
  await client.query('UPDATE public.presence SET is_online=false');
  const l = await account('b', { online: true });
  const start = (media, rate) => as(g, (c) => c.query('SELECT public.cash_start_call($1,$2) id', [media, rate.customer_paisa]));
  const end = (id) => q(g, 'SELECT public.cash_end_call($1,false)', [id]);

  await q(g, 'SELECT public.safety_set_call_block($1,true,false)', [l]);
  await assert.rejects(() => start('audio', audio), msg('No listener available'));
  const dv = (await start('video', video)).rows[0].id;
  assert.equal((await q(l, 'SELECT dispatch_id FROM public.cash_incoming()')).rows[0]?.dispatch_id, dv);
  await end(dv);
  t.check('audio block: the Listener is not rung for audio calls, but still rings for video');

  await q(g, 'SELECT public.safety_set_call_block($1,false,true)', [l]);
  const da = (await start('audio', audio)).rows[0].id;
  assert.equal((await q(l, 'SELECT dispatch_id FROM public.cash_incoming()')).rows[0]?.dispatch_id, da);
  await end(da);
  await assert.rejects(() => start('video', video), msg('No listener available'));
  t.check('video block: the Listener rings for audio, not for video');

  // The Listener blocking the Guest counts the same way; the ring list and hidden-offer view follow.
  await q(g, 'SELECT public.safety_set_call_block($1,false,false)', [l]);
  await q(l, 'SELECT public.safety_set_call_block($1,true,false)', [g]);
  await assert.rejects(() => start('audio', audio), msg('No listener available'));
  const dv2 = (await start('video', video)).rows[0].id;
  await end(dv2);
  await q(l, 'SELECT public.safety_unblock_user($1)', [g]);
  t.check('the Listener blocking the Guest for audio works the same way; unblock clears it');

  // The online list switches off only the blocked media.
  await q(g, 'SELECT public.safety_set_call_block($1,true,false)', [l]);
  const row = (await q(g, 'SELECT * FROM public.safety_online_listeners_by_media() WHERE id=$1', [l])).rows[0];
  assert.deepEqual([row.accepts_audio, row.accepts_video], [false, true]);
  await q(g, 'SELECT public.safety_set_call_block($1,true,true)', [l]);
  assert.equal((await q(g, 'SELECT * FROM public.safety_online_listeners_by_media() WHERE id=$1', [l])).rows.length, 0);
  const mine = (await q(g, 'SELECT * FROM public.safety_my_call_blocks()')).rows;
  assert.deepEqual([mine[0].audio, mine[0].video], [true, true]);
  t.check('the online list turns off the blocked media only, and hides a Listener blocked for both');

  // The old one-button block still means both, and a block is one switch each: chat is untouched.
  await q(g, 'SELECT public.safety_unblock_user($1)', [l]);
  await q(g, 'SELECT public.safety_block_user($1)', [l]);
  const old = (await q(g, 'SELECT * FROM public.safety_my_call_blocks()')).rows[0];
  assert.deepEqual([old.audio, old.video], [true, true]);
  await assert.rejects(() => start('audio', audio), msg('No listener available'));
  await assert.rejects(() => start('video', video), msg('No listener available'));
  await assert.rejects(() => q(g, 'SELECT public.safety_set_call_block($1,true,true)', [g]), code('22023'));
  await q(g, 'SELECT public.safety_unblock_user($1)', [l]);
  t.check('the old block button blocks audio and video both; blocking yourself is refused');

  // Booking ----------------------------------------------------------------------------------------------
  await client.query('CREATE TABLE IF NOT EXISTS booking_private.test_clock(at timestamptz)');
  await client.query('DELETE FROM booking_private.test_clock');
  await client.query('INSERT INTO booking_private.test_clock VALUES ($1)', [iso(T0)]);
  await client.query(`CREATE OR REPLACE FUNCTION booking_private.now() RETURNS timestamptz LANGUAGE sql VOLATILE SET search_path TO ''
    AS $$ SELECT coalesce((SELECT at FROM booking_private.test_clock), clock_timestamp()) $$`);
  await w.simulateApprovedFlag('calls.scheduled_bookings', true);
  try {
    const L = await account('b');
    const G = await account('a', { balance: 100_000 });
    const mixed = (await q(L, 'SELECT public.booking_save_slot($1,$2,$3,60,$4) s', [null, iso(T0 + 60 * M), iso(T0 + 180 * M), 'audio_video'])).rows[0].s;
    const only = (await q(L, 'SELECT public.booking_save_slot($1,$2,$3,60,$4) s', [null, iso(T0 + 240 * M), iso(T0 + 360 * M), 'audio'])).rows[0].s;
    const slots = async () => (await q(G, 'SELECT public.booking_slots($1) s', [L])).rows[0].s ?? [];
    const book = (slot, media) => q(G, 'SELECT public.booking_book($1,$2,10,$3) b', [slot.id, iso(slot.startsAt), media]);
    assert.equal((await slots()).length, 2);

    await q(G, 'SELECT public.safety_set_call_block($1,true,false)', [L]);
    const afterAudio = await slots();
    assert.deepEqual(afterAudio.map((s) => s.mode), ['audio_video']);
    await assert.rejects(() => book(mixed, 'audio'), msg('Slot not found'));
    await assert.rejects(() => book(only, 'audio'), msg('Slot not found'));
    const ok = (await book(mixed, 'video')).rows[0].b;
    assert.equal(ok.status, 'confirmed');
    t.check('audio block: audio-only slots disappear, an audio+video slot stays and can be booked for video, not audio');

    await q(G, 'SELECT public.safety_set_call_block($1,false,true)', [L]);
    assert.equal((await slots()).length, 2);
    await assert.rejects(() => book(mixed, 'video'), msg('Slot not found'));
    const ok2 = (await book(only, 'audio')).rows[0].b;
    assert.equal(ok2.status, 'confirmed');
    t.check('video block: audio slots can be booked, video bookings are refused');

    await q(G, 'SELECT public.safety_set_call_block($1,true,true)', [L]);
    assert.equal((await slots()).length, 0);
    t.check('both blocked: the Listener has no slots for that Guest');
  } finally {
    await client.query("UPDATE growth.feature_flags SET enabled=false, locked_off=true WHERE key='calls.scheduled_bookings'");
  }
  return t.count;
}
