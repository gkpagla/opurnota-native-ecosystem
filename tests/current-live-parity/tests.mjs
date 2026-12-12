import assert from 'node:assert/strict';
import crypto from 'node:crypto';

export async function runParityTests(client, newClient) {
  let checks = 0;
  let phone = 100;
  const passed = () => { checks += 1; };
  async function identity(role, balance = 0, audio = true, video = true) {
    const id = crypto.randomUUID();
    await client.query('INSERT INTO auth.users(id) VALUES($1)', [id]);
    await client.query('INSERT INTO public.profiles(id,nickname,phone,role,is_verified) VALUES($1,$2,$3,$4,true)', [id, `Synthetic ${role}`, `017${String(phone++).padStart(8, '0')}`, role]);
    await client.query('INSERT INTO public.presence(user_id,is_online,accepts_audio,accepts_video) VALUES($1,true,$2,$3)', [id, audio, video]);
    await client.query('INSERT INTO public.cash_wallets(user_id) VALUES($1)', [id]);
    if (balance) await client.query("SELECT support_private.cash_post($1,'adjustment',$2,$3,'synthetic local funding')", [id,balance,crypto.randomUUID()]);
    return id;
  }
  async function impersonate(connection, id) {
    await connection.query("SELECT set_config('request.jwt.claims',$1,false)", [JSON.stringify({ sub:id, role:'authenticated', aal:'aal2' })]);
  }
  async function fixture(media, seconds, freeSeconds, balance = 10000, endTime = '2026-12-12T18:05:00Z') {
    const caller = await identity('a',balance);
    const listener = await identity('b');
    const rate = (await client.query('SELECT * FROM public.cash_rates WHERE media=$1',[media])).rows[0];
    const call = (await client.query('INSERT INTO public.calls(caller_id,listener_id) VALUES($1,$2) RETURNING id',[caller,listener])).rows[0].id;
    const end = new Date(endTime);
    const start = new Date(end.getTime()-seconds*1000);
    await client.query('INSERT INTO public.daily_free_usage(user_id,usage_date,used_seconds) VALUES($1,($2::timestamptz AT TIME ZONE \'Asia/Dhaka\')::date,0)',[caller,start]);
    const dispatch = (await client.query("INSERT INTO public.cash_dispatches(caller_id,listener_id,call_id,media,customer_paisa,listener_paisa,state,media_at,stop_at,free_seconds) VALUES($1,$2,$3,$4,$5,$6,'connected',$7,$8,$9) RETURNING id",[caller,listener,call,media,rate.customer_paisa,rate.listener_paisa,start,end,freeSeconds])).rows[0].id;
    await client.query('UPDATE public.presence SET is_busy=true WHERE user_id=$1',[listener]);
    return {caller,listener,rate,call,dispatch,end,start,balance};
  }
  for (const media of ['audio','video']) {
    for (const freeSeconds of [0,60]) {
      for (const seconds of [0,1,59,60,61,119,120,121]) {
        const f = await fixture(media,seconds,freeSeconds);
        await client.query('SELECT support_private.cash_close($1,$2)',[f.dispatch,f.end]);
        const actual = (await client.query('SELECT kind,paisa FROM public.cash_ledger WHERE source=$1',[f.dispatch])).rows;
        const freeUsed = Math.min(seconds,freeSeconds);
        const paid = seconds-freeUsed;
        const charge = Math.ceil(paid/60)*f.rate.customer_paisa;
        const earning = Math.floor(((freeUsed+paid)*f.rate.listener_paisa+30)/60);
        const amount = kind => actual.filter(r=>r.kind===kind).reduce((sum,r)=>sum+Number(r.paisa),0);
        assert.equal(amount('charge'),charge === 0 ? 0 : -charge);
        assert.equal(amount('earning'),earning);
        assert.equal(amount('platform'),charge-earning);
        assert.equal(actual.reduce((sum,r)=>sum+Number(r.paisa),0),0);
        const wallet = (await client.query('SELECT balance_paisa FROM public.cash_wallets WHERE user_id=$1',[f.caller])).rows[0];
        assert.equal(Number(wallet.balance_paisa),f.balance-charge);
        await client.query('SELECT support_private.cash_close($1,$2)',[f.dispatch,f.end]);
        assert.equal((await client.query('SELECT count(*)::int AS n FROM public.cash_ledger WHERE source=$1',[f.dispatch])).rows[0].n,actual.length);
        const usage = (await client.query('SELECT used_seconds FROM public.daily_free_usage WHERE user_id=$1',[f.caller])).rows[0].used_seconds;
        assert.equal(usage,freeUsed>0?60:0);
        const presence = (await client.query('SELECT is_busy FROM public.presence WHERE user_id=$1',[f.listener])).rows[0];
        assert.equal(presence.is_busy,false);
        passed();
      }
    }
  }
  const lowRate = (await client.query("SELECT * FROM public.cash_rates WHERE media='audio'")).rows[0];
  const limited = await fixture('audio',121,0,lowRate.customer_paisa);
  const connections = [newClient(),newClient()];
  try {
    await Promise.all(connections.map(c=>c.connect()));
    await Promise.all(connections.map(c=>c.query('SELECT support_private.cash_close($1,$2)',[limited.dispatch,limited.end])));
    const rows = (await client.query('SELECT kind,paisa FROM public.cash_ledger WHERE source=$1',[limited.dispatch])).rows;
    assert.equal(rows.filter(r=>r.kind==='charge').length,1);
    assert.equal(Number(rows.find(r=>r.kind==='charge').paisa),-lowRate.customer_paisa);
    assert.equal(Number((await client.query('SELECT balance_paisa FROM public.cash_wallets WHERE user_id=$1',[limited.caller])).rows[0].balance_paisa),0);
    passed();
  } finally { await Promise.all(connections.map(c=>c.end())); }

  await client.query('UPDATE public.presence SET is_online=false');
  const caller = await identity('a',10000);
  const audio = await identity('b',0,true,false);
  const video = await identity('b',0,false,true);
  const dual = await identity('b');
  await impersonate(client,caller);
  const dispatch = (await client.query("SELECT public.cash_start_call('audio',$1) AS id",[lowRate.customer_paisa])).rows[0].id;
  const offers = (await client.query('SELECT listener_id FROM public.cash_offers WHERE dispatch_id=$1',[dispatch])).rows.map(r=>r.listener_id).sort();
  assert.deepEqual(offers,[audio,dual].sort()); passed();
  await client.query('SELECT public.cash_end_call($1,false)',[dispatch]);
  const videoRate=(await client.query("SELECT customer_paisa FROM public.cash_rates WHERE media='video'")).rows[0].customer_paisa;
  const raceDispatch=(await client.query("SELECT public.cash_start_call('video',$1) AS id",[videoRate])).rows[0].id;
  assert.deepEqual((await client.query('SELECT listener_id FROM public.cash_offers WHERE dispatch_id=$1',[raceDispatch])).rows.map(r=>r.listener_id).sort(),[video,dual].sort()); passed();
  const listeners=[newClient(),newClient()];
  let results;
  try {
    await Promise.all(listeners.map(c=>c.connect()));
    await Promise.all(listeners.map((c,i)=>impersonate(c,[video,dual][i])));
    results=await Promise.all(listeners.map(c=>c.query('SELECT public.cash_answer_call($1,true) AS id',[raceDispatch])));
    assert.equal(results.filter(r=>r.rows[0].id).length,1); passed();
  } finally { await Promise.all(listeners.map(c=>c.end())); }
  const accepted=(await client.query('SELECT listener_id,call_id FROM public.cash_dispatches WHERE id=$1',[raceDispatch])).rows[0];
  await impersonate(client,audio);
  await assert.rejects(()=>client.query('SELECT public.cash_end_call($1,true)',[accepted.call_id]),e=>e.code==='42501'); passed();
  await impersonate(client,caller);
  await client.query('SELECT public.cash_end_call($1,true)',[accepted.call_id]);
  assert.equal((await client.query('SELECT is_busy FROM public.presence WHERE user_id=$1',[accepted.listener_id])).rows[0].is_busy,false); passed();
  await client.query('UPDATE public.presence SET is_online=(user_id=$1)',[dual]);
  const dualDispatch=(await client.query("SELECT public.cash_start_call('audio',$1) AS id",[lowRate.customer_paisa])).rows[0].id;
  await impersonate(client,dual);
  const dualCall=(await client.query('SELECT public.cash_answer_call($1,true) AS id',[dualDispatch])).rows[0].id;
  await impersonate(client,caller);
  const directory=(await client.query('SELECT * FROM public.online_listeners_by_media()')).rows;
  for(const mode of ['accepts_audio','accepts_video']) {
    const visible=directory.filter(r=>r[mode]);
    assert.equal(visible.find(r=>r.id===dual)?.is_busy,true); passed();
  }
  await client.query('SELECT public.cash_end_call($1,true)',[dualCall]);
  const before=Number((await client.query('SELECT balance_paisa FROM public.cash_wallets WHERE user_id=$1',[caller])).rows[0].balance_paisa);
  await assert.rejects(()=>client.query("SELECT public.admin_adjust_cash($1,$2,100,'unauthorized synthetic request')",[crypto.randomUUID(),caller]),e=>e.code==='42501'); passed();
  assert.equal(Number((await client.query('SELECT balance_paisa FROM public.cash_wallets WHERE user_id=$1',[caller])).rows[0].balance_paisa),before);
  await impersonate(client,dual);
  await assert.rejects(()=>client.query("SELECT public.cash_start_call('audio',$1)",[lowRate.customer_paisa]),e=>e.code==='42501'); passed();
  await client.query("SELECT set_config('request.jwt.claims','{}',false)");
  await assert.rejects(()=>client.query("SELECT public.cash_start_call('audio',$1)",[lowRate.customer_paisa]),e=>e.code==='42501'); passed();
  assert.equal((await client.query('SELECT * FROM public.online_listeners_by_media()')).rows.length,0); passed();
  const midnight=await fixture('audio',60,60,10000,'2026-12-12T18:00:30Z');
  await client.query('SELECT support_private.cash_close($1,$2)',[midnight.dispatch,midnight.end]);
  const usage=(await client.query('SELECT usage_date::text,used_seconds FROM public.daily_free_usage WHERE user_id=$1',[midnight.caller])).rows;
  assert.deepEqual(usage,[{usage_date:'2026-12-12',used_seconds:60}]); passed();
  const dailyCaller=await identity('a');
  await client.query("INSERT INTO public.daily_free_usage(user_id,usage_date,used_seconds) VALUES($1,(now() AT TIME ZONE 'Asia/Dhaka')::date-1,60)",[dailyCaller]);
  await impersonate(client,dailyCaller);
  const today=(await client.query("SELECT public.cash_start_call('audio',$1) AS id",[lowRate.customer_paisa])).rows[0].id;
  assert.ok(today); passed();
  await client.query('SELECT public.cash_end_call($1,false)',[today]);
  await client.query("INSERT INTO public.daily_free_usage(user_id,usage_date,used_seconds) VALUES($1,(now() AT TIME ZONE 'Asia/Dhaka')::date,60)",[dailyCaller]);
  await assert.rejects(()=>client.query("SELECT public.cash_start_call('audio',$1)",[lowRate.customer_paisa]),e=>e.message==='Insufficient cash balance'); passed();
  assert.equal(Number((await client.query('SELECT count(*) FROM public.cash_wallets w WHERE w.balance_paisa<>(SELECT coalesce(sum(l.paisa),0) FROM public.cash_ledger l WHERE l.user_id=w.user_id)')).rows[0].count),0); passed();
  console.log(`PASS ${checks} isolated PostgreSQL checks covering billing boundaries, free-usage parity, idempotency, two-connection settlement and answer races, media routing, authorization and ledger reconciliation`);
  return checks;
}
