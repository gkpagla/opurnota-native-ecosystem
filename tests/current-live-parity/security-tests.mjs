import assert from 'node:assert/strict';
import crypto from 'node:crypto';

export async function runSecurityAndPaymentTests(client, newClient) {
  let checks=0;
  let phone=100;
  const passed=()=>{checks+=1;};
  async function account(role,balance=0) {
    const id=crypto.randomUUID();
    await client.query('INSERT INTO auth.users(id) VALUES($1)',[id]);
    await client.query('INSERT INTO public.profiles(id,nickname,phone,role,is_verified) VALUES($1,$2,$3,$4,true)',[id,`Synthetic permissions ${role}`,`018${String(phone++).padStart(8,'0')}`,role]);
    await client.query('INSERT INTO public.cash_wallets(user_id) VALUES($1)',[id]);
    if(balance)await client.query("SELECT support_private.cash_post($1,'adjustment',$2,$3,'synthetic funding')",[id,balance,crypto.randomUUID()]);
    return id;
  }
  async function asUser(connection,id,callback,aal='aal2') {
    await connection.query("SELECT set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:id,role:'authenticated',aal})]);
    await connection.query('SET ROLE authenticated');
    try{return await callback(connection);}finally{await connection.query('RESET ROLE');}
  }
  const balance=async id=>Number((await client.query('SELECT balance_paisa FROM public.cash_wallets WHERE user_id=$1',[id])).rows[0].balance_paisa);
  const caller=await account('a',10000);
  const peer=await account('a',5000);
  const listener=await account('b',50000);
  const admin=await account('admin');
  const admin2=await account('admin');
  await asUser(client,caller,async c=>{
    assert.equal((await c.query('SELECT id FROM public.profiles WHERE id=$1',[caller])).rows.length,1);passed();
    assert.equal((await c.query('SELECT id FROM public.profiles WHERE id=$1',[peer])).rows.length,0);passed();
    assert.equal((await c.query('SELECT user_id FROM public.cash_wallets WHERE user_id=$1',[peer])).rows.length,0);passed();
    await assert.rejects(()=>c.query('SELECT phone FROM public.profiles'),e=>e.code==='42501');passed();
    await assert.rejects(()=>c.query('UPDATE public.cash_wallets SET balance_paisa=999999 WHERE user_id=$1',[caller]),e=>e.code==='42501');passed();
    await assert.rejects(()=>c.query("UPDATE public.profiles SET role='admin' WHERE id=$1",[caller]),e=>e.code==='42501');passed();
    await assert.rejects(()=>c.query("SELECT support_private.cash_post($1,'adjustment',100,$2,'unauthorized')",[caller,crypto.randomUUID()]),e=>e.code==='42501');passed();
  });
  assert.equal(await balance(caller),10000);
  await client.query("SELECT set_config('request.jwt.claims','{}',false)");
  await client.query('SET ROLE anon');
  try{await assert.rejects(()=>client.query('SELECT * FROM public.cash_wallets'),e=>e.code==='42501');passed();}finally{await client.query('RESET ROLE');}
  const deposit=crypto.randomUUID();
  await asUser(client,caller,c=>c.query("SELECT public.cash_request($1,'deposit',32000)",[deposit]));
  assert.equal(await balance(caller),10000);passed();
  await asUser(client,caller,c=>c.query("SELECT public.cash_request($1,'deposit',32000)",[deposit]));
  assert.equal((await client.query('SELECT count(*)::int AS n FROM public.cash_requests WHERE id=$1',[deposit])).rows[0].n,1);passed();
  await asUser(client,caller,async c=>{await assert.rejects(()=>c.query("SELECT public.cash_request($1,'deposit',0)",[crypto.randomUUID()]),e=>e.message==='Invalid cash amount');passed();});
  await asUser(client,listener,async c=>{await assert.rejects(()=>c.query("SELECT public.cash_request($1,'deposit',10000)",[crypto.randomUUID()]),e=>e.code==='42501');passed();});
  await asUser(client,caller,async c=>{await assert.rejects(()=>c.query("SELECT public.cash_request($1,'withdrawal',10000,'bkash','01700000000')",[crypto.randomUUID()]),e=>e.code==='42501');passed();});
  await asUser(client,caller,async c=>{await assert.rejects(()=>c.query("SELECT public.admin_review_cash($1,'approved','bkash','SYNTH001')",[deposit]),e=>e.code==='42501');passed();});
  await asUser(client,admin,async c=>{await assert.rejects(()=>c.query("SELECT public.admin_review_cash($1,'approved','bkash','SYNTH001')",[deposit]),e=>e.code==='42501');passed();},'aal1');
  const reviewers=[newClient(),newClient()];
  try{
    await Promise.all(reviewers.map(c=>c.connect()));
    await Promise.all(reviewers.map((c,i)=>asUser(c,[admin,admin2][i],connection=>connection.query("SELECT public.admin_review_cash($1,'approved','bkash','SYNTH001')",[deposit]))));
    assert.equal(await balance(caller),42000);passed();
    assert.equal((await client.query("SELECT count(*)::int AS n FROM public.cash_ledger WHERE source=$1 AND kind='deposit'",[deposit])).rows[0].n,1);passed();
  }finally{await Promise.all(reviewers.map(c=>c.end()));}
  const duplicate=crypto.randomUUID();
  await asUser(client,caller,c=>c.query("SELECT public.cash_request($1,'deposit',10000)",[duplicate]));
  await asUser(client,admin,async c=>{await assert.rejects(()=>c.query("SELECT public.admin_review_cash($1,'approved','bkash','SYNTH001')",[duplicate]),e=>e.code==='23505');passed();});
  assert.equal(await balance(caller),42000);
  await asUser(client,admin,c=>c.query("SELECT public.admin_review_cash($1,'rejected')",[duplicate]));
  assert.equal(await balance(caller),42000);passed();

  const withdrawal=crypto.randomUUID();
  await asUser(client,listener,c=>c.query("SELECT public.cash_request($1,'withdrawal',10000,'bkash','01700000000')",[withdrawal]));
  assert.equal(await balance(listener),40000);passed();
  await asUser(client,listener,c=>c.query("SELECT public.cash_request($1,'withdrawal',10000,'bkash','01700000000')",[withdrawal]));
  assert.equal(await balance(listener),40000);passed();
  await asUser(client,listener,async c=>{await assert.rejects(()=>c.query("SELECT public.cash_request($1,'withdrawal',9999,'bkash','01700000000')",[crypto.randomUUID()]),e=>e.message==='Invalid withdrawal details');passed();});
  const insufficient=crypto.randomUUID();
  await asUser(client,listener,async c=>{await assert.rejects(()=>c.query("SELECT public.cash_request($1,'withdrawal',90000,'bkash','01700000000')",[insufficient]),e=>e.message==='Insufficient cash balance');passed();});
  assert.equal((await client.query('SELECT count(*)::int AS n FROM public.cash_requests WHERE id=$1',[insufficient])).rows[0].n,0);passed();
  await client.query("UPDATE public.cash_requests SET due_on=(now() AT TIME ZONE 'Asia/Dhaka')::date+1 WHERE id=$1",[withdrawal]);
  await asUser(client,admin,async c=>{await assert.rejects(()=>c.query("SELECT public.admin_review_cash($1,'paid',NULL,'SYNTH002')",[withdrawal]),e=>e.message==='Invalid status or payment not due');passed();});
  const rejectors=[newClient(),newClient()];
  try{
    await Promise.all(rejectors.map(c=>c.connect()));
    await Promise.all(rejectors.map((c,i)=>asUser(c,[admin,admin2][i],connection=>connection.query("SELECT public.admin_review_cash($1,'rejected')",[withdrawal]))));
    assert.equal(await balance(listener),50000);passed();
    assert.equal((await client.query("SELECT count(*)::int AS n FROM public.cash_ledger WHERE source=$1 AND kind='refund'",[withdrawal])).rows[0].n,1);passed();
  }finally{await Promise.all(rejectors.map(c=>c.end()));}
  const paid=crypto.randomUUID();
  await asUser(client,listener,c=>c.query("SELECT public.cash_request($1,'withdrawal',10000,'nagad','01800000000')",[paid]));
  await client.query("UPDATE public.cash_requests SET due_on=(now() AT TIME ZONE 'Asia/Dhaka')::date WHERE id=$1",[paid]);
  await asUser(client,admin,c=>c.query("SELECT public.admin_review_cash($1,'paid',NULL,'SYNTH003')",[paid]));
  assert.equal(await balance(listener),40000);passed();
  await asUser(client,admin,c=>c.query("SELECT public.admin_review_cash($1,'rejected')",[paid]));
  assert.equal(await balance(listener),40000);passed();
  const racing=[newClient(),newClient()];
  const requestIds=[crypto.randomUUID(),crypto.randomUUID()];
  try{
    await Promise.all(racing.map(c=>c.connect()));
    const results=await Promise.allSettled(racing.map((c,i)=>asUser(c,listener,connection=>connection.query("SELECT public.cash_request($1,'withdrawal',30000,'rocket','01900000000')",[requestIds[i]]))));
    assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
    assert.equal(await balance(listener),10000);passed();
  }finally{await Promise.all(racing.map(c=>c.end()));}
  const calendar=[
    ['2026-12-01','2026-12-10'],['2026-12-10','2026-12-10'],
    ['2026-12-11','2026-12-20'],['2026-12-20','2026-12-20'],
    ['2026-12-21','2026-12-30'],['2026-12-30','2026-12-30'],
    ['2026-12-31','2027-01-10'],['2027-02-21','2027-02-28'],
    ['2028-02-21','2028-02-29'],
  ];
  for(const [input,expected] of calendar){
    assert.equal((await client.query('SELECT support_private.next_payout_day($1::date)::text AS day',[input])).rows[0].day,expected);passed();
  }
  const adjustment=crypto.randomUUID();
  const beforeAdjustment=await balance(caller);
  const adjusters=[newClient(),newClient()];
  try{
    await Promise.all(adjusters.map(c=>c.connect()));
    await Promise.all(adjusters.map((c,i)=>asUser(c,[admin,admin2][i],connection=>connection.query("SELECT public.admin_adjust_cash($1,$2,987,'synthetic adjustment')",[adjustment,caller]))));
    assert.equal(await balance(caller),beforeAdjustment+987);passed();
    const entries=(await client.query('SELECT note FROM public.cash_ledger WHERE source=$1',[adjustment])).rows;
    assert.equal(entries.length,1);
    assert.ok(entries[0].note.includes(admin)||entries[0].note.includes(admin2));passed();
  }finally{await Promise.all(adjusters.map(c=>c.end()));}
  await asUser(client,admin,async c=>{await assert.rejects(()=>c.query("SELECT public.admin_adjust_cash($1,$2,100,'synthetic invalid target')",[crypto.randomUUID(),listener]),e=>e.message==='Direct deposits are only available for Group A');passed();});
  const month=(await client.query("SELECT to_char(date_trunc('month',now() AT TIME ZONE 'Asia/Dhaka')-interval '1 month','YYYY-MM-DD') AS month")).rows[0].month;
  const rate=(await client.query("SELECT * FROM public.cash_rates WHERE media='audio'")).rows[0];
  await client.query("INSERT INTO public.cash_dispatches(caller_id,listener_id,media,customer_paisa,listener_paisa,state,paid_seconds,closed_at) VALUES($1,$2,'audio',$3,$4,'closed',600,($5::date+interval '10 days') AT TIME ZONE 'Asia/Dhaka')",[caller,listener,rate.customer_paisa,rate.listener_paisa,month]);
  await asUser(client,admin,c=>c.query('SELECT public.admin_cash_set_bonus_tier(5,200)'));
  await asUser(client,admin,c=>c.query('SELECT public.admin_cash_set_bonus_tier(10,500)'));
  const beforeBonus=await balance(listener);
  const preview=await asUser(client,admin,c=>c.query('SELECT * FROM public.admin_cash_bonus_round($1,false)',[month]));
  assert.equal(Number(preview.rows.find(r=>r.user_id===listener).bonus_paisa),500);
  assert.equal(await balance(listener),beforeBonus);passed();
  const awarders=[newClient(),newClient()];
  try{
    await Promise.all(awarders.map(c=>c.connect()));
    await Promise.all(awarders.map((c,i)=>asUser(c,[admin,admin2][i],connection=>connection.query('SELECT * FROM public.admin_cash_bonus_round($1,true)',[month]))));
    assert.equal(await balance(listener),beforeBonus+500);passed();
    assert.equal((await client.query('SELECT count(*)::int AS n FROM support_private.cash_bonuses WHERE month=$1 AND listener_id=$2',[month,listener])).rows[0].n,1);passed();
  }finally{await Promise.all(awarders.map(c=>c.end()));}
  await asUser(client,admin,c=>c.query('SELECT public.admin_cash_set_bonus_tier(10,700)'));
  await asUser(client,admin,c=>c.query('SELECT * FROM public.admin_cash_bonus_round($1,true)',[month]));
  assert.equal(await balance(listener),beforeBonus+500);passed();
  await asUser(client,caller,async c=>{await assert.rejects(()=>c.query('SELECT * FROM public.admin_cash_bonus_round($1,false)',[month]),e=>e.code==='42501');passed();});
  await asUser(client,admin,async c=>{await assert.rejects(()=>c.query("SELECT * FROM public.admin_cash_bonus_round(date_trunc('month',now() AT TIME ZONE 'Asia/Dhaka')::date,true)"),e=>e.message==='Select a completed month');passed();});
  const announcementA=crypto.randomUUID(),announcementB=crypto.randomUUID();
  await asUser(client,admin,c=>c.query("INSERT INTO public.group_announcements(id,audience,body) VALUES($1,'a','Synthetic guest announcement'),($2,'b','Synthetic listener announcement')",[announcementA,announcementB]));
  await asUser(client,caller,async c=>{
    assert.deepEqual((await c.query('SELECT id FROM public.group_announcements WHERE id=ANY($1::uuid[])',[[announcementA,announcementB]])).rows.map(r=>r.id),[announcementA]);passed();
    await assert.rejects(()=>c.query("INSERT INTO public.group_announcements(audience,body) VALUES('a','unauthorized reply')"),e=>e.code==='42501');passed();
  });
  await asUser(client,listener,async c=>{
    assert.deepEqual((await c.query('SELECT id FROM public.group_announcements WHERE id=ANY($1::uuid[])',[[announcementA,announcementB]])).rows.map(r=>r.id),[announcementB]);passed();
    await assert.rejects(()=>c.query("UPDATE public.group_announcements SET body='unauthorized edit' WHERE id=$1",[announcementB]),e=>e.code==='42501');passed();
    await assert.rejects(()=>c.query('DELETE FROM public.group_announcements WHERE id=$1',[announcementB]),e=>e.code==='42501');passed();
  });
  await asUser(client,admin,async c=>{
    assert.equal((await c.query('SELECT id FROM public.group_announcements WHERE id=ANY($1::uuid[])',[[announcementA,announcementB]])).rows.length,2);passed();
  });
  await asUser(client,admin,async c=>{
    await assert.rejects(()=>c.query("INSERT INTO public.group_announcements(audience,body) VALUES('b','MFA missing')"),e=>e.code==='42501');passed();
  },'aal1');
  assert.equal(Number((await client.query('SELECT count(*) FROM public.cash_wallets w WHERE w.balance_paisa<>(SELECT coalesce(sum(l.paisa),0) FROM public.cash_ledger l WHERE l.user_id=w.user_id)')).rows[0].count),0);passed();
  console.log(`PASS ${checks} additional real-role checks covering RLS, payments, MFA, concurrent reviews/refunds/withdrawals/bonuses, payout calendar and audience-restricted read-only announcements`);
  return checks;
}
