-- 117 Balances are kept per phone (device), not per method only: two phones of the same method no longer mix their balance history.
alter table pay_auto.balances add column if not exists device_id uuid;
update pay_auto.balances b set device_id=(select s.device_id from pay_auto.sms s where s.method=b.method and s.balance_paisa=b.balance_paisa and s.sms_time=b.sms_time limit 1) where b.device_id is null;
alter table pay_auto.balances drop constraint if exists balances_method_balance_paisa_sms_time_key;
drop index if exists pay_auto.balances_method_balance_paisa_sms_time_key;
create unique index if not exists balances_dev_method_bal_time on pay_auto.balances(coalesce(device_id,'00000000-0000-0000-0000-000000000000'::uuid),method,balance_paisa,sms_time);
create or replace function pay_auto.try_match(p_sms bigint) returns text
language plpgsql security definer set search_path='' as $$
declare s pay_auto.sms%rowtype; r public.cash_requests%rowtype; lim bigint; why text; other uuid;
begin
  select * into s from pay_auto.sms where id=p_sms for update;
  if not found or s.status in('credited','used') then return 'skip'; end if;
  select * into r from public.cash_requests
   where kind='deposit' and trx_method=s.method and trx_id=s.trx_id for update;
  if not found then
    -- ID differs from what the user typed? A notification-credited request with the same number+amount and no matching SMS => alert Admin
    if s.sender_no is not null then
      select q.id into other from public.cash_requests q where q.kind='deposit' and q.auto_state='credited_notif' and q.trx_method=s.method
         and q.from_number=s.sender_no and q.paisa=s.paisa and s.sms_time between q.created_at-interval '6 hours' and q.reviewed_at+interval '1 hour'
         and not exists(select 1 from pay_auto.sms z where z.request_id=q.id and z.id<>s.id) limit 1;
      if other is not null then
        update pay_auto.sms set status='suspect',request_id=other,note='id differs from credited payment' where id=s.id;
        update public.cash_requests set auto_state='id_mismatch' where id=other;
        insert into pay_auto.user_flags(user_id,level,reason) select q.user_id,'notif_wait','sms id differs from credited payment' from public.cash_requests q where q.id=other on conflict(user_id) do nothing;
        return 'suspect'; end if;
    end if;
    update pay_auto.sms set status='unmatched' where id=s.id; return 'unmatched';
  end if;
  if r.status<>'pending' then
    update pay_auto.sms set status='used',request_id=r.id,note='request already processed' where id=s.id;
    return 'used';
  end if;
  why:=null;
  if s.sms_time < (select d.created_at from pay_auto.devices d where d.id=s.device_id) then why:='before phone start';
  elsif r.auto_state='sibling_credited' then why:='sibling credited';
  elsif exists(select 1 from pay_auto.user_flags f where f.user_id=r.user_id and f.level='manual') then why:='user needs approval';
  elsif r.from_number is null and s.method in('bkash','rocket') and r.created_at>=coalesce((pay_auto.setting('number_required_since'))#>>'{}','2999-01-01')::timestamptz then why:='number not given';
  elsif r.from_number is not null and s.sender_no is null and s.sender_tail is null then why:='sms has no number';
  elsif r.from_number is not null and ((s.method<>'rocket' and s.sender_no is not null and r.from_number<>s.sender_no)
        or (s.method='rocket' and s.sender_tail is not null and not pay_auto.rocket_ok(r.from_number,s.sender_tail))) then why:='sender number differs';
  elsif exists(select 1 from pay_auto.notifs y where y.status='credited' and y.method=s.method and y.from_number=coalesce(s.sender_no,r.from_number) and y.paisa=s.paisa
               and y.request_id<>r.id and y.notif_time between s.sms_time-interval '30 minutes' and s.sms_time+interval '30 minutes') then why:='already credited via notification';
  elsif exists(select 1 from public.cash_requests a where a.user_id=r.user_id and a.kind='deposit' and a.status='approved'
                 and a.id<>r.id and a.paisa=s.paisa and a.reviewed_at>=s.sms_time and a.created_at>=s.sms_time-interval '6 hours'
                 and not exists(select 1 from pay_auto.sms x where x.request_id=a.id and x.status='credited')
                 and not exists(select 1 from pay_auto.notifs y where y.request_id=a.id and y.status='credited')) then why:='possible already added';
  elsif s.sms_time < r.created_at - interval '6 hours' or s.sms_time > now()+interval '5 minutes' then why:='time mismatch';
  elsif s.paisa<>r.paisa then why:='amount mismatch';
  elsif s.balance_paisa is not null and (s.balance_paisa < s.paisa or (
      exists(select 1 from pay_auto.balances b where b.method=s.method and b.device_id=s.device_id and b.sms_time between s.sms_time-interval '14 days' and s.sms_time
             and not (b.balance_paisa=s.balance_paisa and b.sms_time=s.sms_time))
      and not exists(select 1 from pay_auto.balances b where b.method=s.method and b.device_id=s.device_id and b.balance_paisa=s.balance_paisa-s.paisa
             and b.sms_time between s.sms_time-interval '14 days' and s.sms_time+interval '1 minute')
      -- gap rule: money the owner SPENT between two payments (an outgoing SMS we never saw) only lowers the balance.
      -- So the new balance may be LOWER than (last known balance + this payment), never HIGHER.
      and not coalesce(s.balance_paisa <= (select b.balance_paisa from pay_auto.balances b where b.method=s.method and b.device_id=s.device_id and b.sms_time<s.sms_time
             and b.sms_time>s.sms_time-interval '14 days' order by b.sms_time desc limit 1)+s.paisa,false))) then why:='balance mismatch';
  end if;
  if why is not null then
    update pay_auto.sms set status='suspect',request_id=r.id,note=why where id=s.id;
    update public.cash_requests set auto_state='review' where id=r.id; return 'suspect';
  end if;
  if coalesce((pay_auto.setting('auto_enabled'))::text::boolean,false) is not true then
    update pay_auto.sms set status='review',request_id=r.id,note='auto off' where id=s.id;
    update public.cash_requests set auto_state='review' where id=r.id; return 'review';
  end if;
  lim:=(pay_auto.setting('approval_limit_paisa'))::text::bigint;
  if (pay_auto.setting('approval_on'))::text::boolean and s.paisa>lim then
    update pay_auto.sms set status='review',request_id=r.id,note='over limit' where id=s.id;
    update public.cash_requests set auto_state='review' where id=r.id; return 'review';
  end if;
  perform pay_auto.credit(s.id,r.id,null);
  return 'credited';
end $$;

create or replace function pay_auto.ingest(p_token_hash text,p_items jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare d pay_auto.devices%rowtype; it jsonb; sid bigint; nid bigint; n int:=0; c int:=0; fn text;
begin
  select * into d from pay_auto.devices where token_hash=p_token_hash and active;
  if not found then raise exception 'bad device' using errcode='42501'; end if;
  update pay_auto.devices set last_seen=now() where id=d.id;
  for it in select * from jsonb_array_elements(coalesce(p_items,'[]')) loop
    if nullif(it->>'balance','') is not null then
      insert into pay_auto.balances(device_id,method,balance_paisa,sms_time) values(d.id,it->>'method',(it->>'balance')::bigint,(it->>'time')::timestamptz) on conflict do nothing;
    end if;
  end loop;
  for it in select * from jsonb_array_elements(coalesce(p_items,'[]')) loop
    if it->>'type'='notif' then
      fn:=pay_auto.num(it->>'from_number');
      continue when fn !~ '^01[0-9]{9}$';
      continue when exists(select 1 from pay_auto.notifs o where o.device_id=d.id and o.from_number=fn and o.paisa=(it->>'paisa')::bigint
                           and abs(extract(epoch from o.notif_time-(it->>'time')::timestamptz))<120);   -- same notification posted/updated twice
      insert into pay_auto.notifs(device_id,method,paisa,from_number,notif_time,raw)
        values(d.id,'nagad',(it->>'paisa')::bigint,fn,(it->>'time')::timestamptz,left(it->>'raw',300)) returning id into nid;
      n:=n+1; if pay_auto.try_match_notif(nid)='credited' then c:=c+1; end if;
      continue;
    end if;
    continue when coalesce(it->>'type','pay')<>'pay';
    insert into pay_auto.sms(device_id,method,trx_id,paisa,from_number,balance_paisa,sms_time,raw,sender_no,sender_tail)
    values(d.id,it->>'method',pay_auto.canon(it->>'trx'),(it->>'paisa')::bigint,it->>'from',nullif(it->>'balance','')::bigint,
           (it->>'time')::timestamptz,left(it->>'raw',600),nullif(pay_auto.num(it->>'sender_no'),''),nullif(regexp_replace(coalesce(it->>'sender_tail',''),'[^0-9]','','g'),''))
    on conflict(method,trx_id) do nothing returning id into sid;
    if sid is not null then n:=n+1; if pay_auto.try_match(sid)='credited' then c:=c+1; end if; end if;
  end loop;
  for sid in select id from pay_auto.sms where status='suspect' and note='balance mismatch' and received_at>now()-interval '24 hours' loop
    if pay_auto.try_match(sid)='credited' then c:=c+1; end if;
  end loop;
  -- waiting notifications whose request just got its ID, or whose twin cleared: retry
  for nid in select id from pay_auto.notifs where status='new' and received_at>now()-interval '6 hours' loop
    if pay_auto.try_match_notif(nid)='credited' then c:=c+1; end if;
  end loop;
  -- sweep: only real evidence holds a user. A missing Nagad SMS alone is NOT evidence (Nagad SMS often never comes).
  -- Evidence: 3 or more submitted IDs, older than 2 hours, for which neither an SMS nor a matching notification ever arrived.
  insert into pay_auto.user_flags(user_id,level,reason)
    select q.user_id,'manual','3 or more IDs with no SMS and no notification in 24h' from public.cash_requests q
     where q.kind='deposit' and q.status='pending' and q.trx_id is not null and q.trx_at between now()-interval '24 hours' and now()-interval '2 hours'
       and not exists(select 1 from pay_auto.sms x where x.method=q.trx_method and x.trx_id=q.trx_id)
       and not exists(select 1 from pay_auto.notifs y where y.method=q.trx_method and y.from_number=q.from_number and y.paisa=q.paisa and y.notif_time>q.trx_at-interval '10 minutes')
     group by q.user_id having count(*)>=3
    on conflict(user_id) do update set level='manual',reason=excluded.reason;
  return jsonb_build_object('saved',n,'credited',c,
    'waiting',(select count(*) from public.cash_requests where kind='deposit' and status='pending' and auto_state='waiting' and trx_at>now()-interval '30 minutes'));
end $$;
