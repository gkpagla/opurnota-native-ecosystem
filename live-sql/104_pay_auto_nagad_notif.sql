-- 104 Nagad by app notification (+ sender number). Run after 103. Notification = fast credit; the later SMS (ID) confirms and uses up the ID.
-- Rules kept: before-phone-start, auto switch, approval limit, one payment = one credit. Extra cap for notification-only credit (default 1000 taka).
insert into pay_auto.settings(key,value) values('notif_limit_paisa','100000') on conflict(key) do nothing;
alter table public.cash_requests add column if not exists from_number text;
alter table pay_auto.sms add column if not exists sender_no text;

create table if not exists pay_auto.notifs(
  id bigserial primary key, device_id uuid references pay_auto.devices(id),
  method text not null default 'nagad' check(method in('bkash','nagad','rocket')),
  paisa bigint not null check(paisa>0), from_number text not null, notif_time timestamptz not null,
  raw text, received_at timestamptz not null default now(),
  status text not null default 'new' check(status in('new','credited','review','used','suspect')),
  request_id uuid, note text);
create index if not exists pay_notifs_idx on pay_auto.notifs(method,from_number,paisa,notif_time);
alter table pay_auto.notifs enable row level security;

create or replace function pay_auto.num(t text) returns text
language sql immutable set search_path='' as $$
  select case when length(d)=13 and left(d,3)='880' then substr(d,3) when length(d)=10 and left(d,1)='1' then '0'||d else d end
  from (select regexp_replace(translate(coalesce(t,''),'০১২৩৪৫৬৭৮৯','0123456789'),'[^0-9]','','g') d) x $$;

-- Credit a request from a notification (amount = notification amount; ID not yet verified, the SMS will verify it)
create or replace function pay_auto.credit_notif(p_notif bigint,p_req uuid) returns void
language plpgsql security definer set search_path='' as $$
declare n pay_auto.notifs%rowtype; r public.cash_requests%rowtype;
begin
  select * into n from pay_auto.notifs where id=p_notif for update;
  select * into r from public.cash_requests where id=p_req for update;
  if r.status<>'pending' or n.status in('credited','used') then return; end if;
  update public.cash_requests set paisa=n.paisa,status='approved',method=n.method,ref=r.trx_id,reviewed_at=now(),auto_state='credited_notif' where id=r.id;
  perform support_private.cash_post(r.user_id,'deposit',n.paisa,r.id,'যাচাইকৃত টাকা জমা (অটো)');
  update pay_auto.notifs set status='credited',request_id=r.id where id=n.id;
  perform support_private.post(r.user_id,NULL,'payment','ওয়ালেটে টাকা যোগ হয়েছে।','cash_review:'||r.id::text);
end $$;

-- Match one notification with ONE waiting request (same number, same amount, ID given). Anything unclear waits for the SMS.
create or replace function pay_auto.try_match_notif(p_notif bigint) returns text
language plpgsql security definer set search_path='' as $$
declare n pay_auto.notifs%rowtype; r public.cash_requests%rowtype; cnt int; lim bigint; nlim bigint;
begin
  select * into n from pay_auto.notifs where id=p_notif for update;
  if not found or n.status in('credited','used') then return 'skip'; end if;
  if n.notif_time < (select d.created_at from pay_auto.devices d where d.id=n.device_id) then
    update pay_auto.notifs set status='suspect',note='before phone start' where id=n.id; return 'suspect'; end if;
  select count(*) into cnt from public.cash_requests q
   where q.kind='deposit' and q.status='pending' and q.trx_method=n.method and q.from_number=n.from_number and q.paisa=n.paisa and q.trx_id is not null
     and n.notif_time between q.created_at-interval '6 hours' and coalesce(q.trx_at,q.created_at)+interval '15 minutes';
  if cnt<>1 then return 'wait'; end if;            -- none yet, or two requests fit: wait for the SMS (ID decides)
  if (select count(*) from pay_auto.notifs o where o.id<>n.id and o.status in('new','review') and o.method=n.method and o.from_number=n.from_number and o.paisa=n.paisa
        and o.notif_time between n.notif_time-interval '6 hours' and n.notif_time+interval '6 hours')>0 then return 'wait'; end if;  -- two payments same number+amount
  select q.* into r from public.cash_requests q
   where q.kind='deposit' and q.status='pending' and q.trx_method=n.method and q.from_number=n.from_number and q.paisa=n.paisa and q.trx_id is not null
     and n.notif_time between q.created_at-interval '6 hours' and coalesce(q.trx_at,q.created_at)+interval '15 minutes' for update;
  if exists(select 1 from public.cash_requests a where a.user_id=r.user_id and a.kind='deposit' and a.status='approved' and a.id<>r.id and a.paisa=n.paisa
              and a.reviewed_at>=n.notif_time and a.created_at>=n.notif_time-interval '6 hours'
              and not exists(select 1 from pay_auto.sms x where x.request_id=a.id and x.status='credited')
              and not exists(select 1 from pay_auto.notifs y where y.request_id=a.id and y.status='credited')) then
    update pay_auto.notifs set status='suspect',request_id=r.id,note='possible already added' where id=n.id; return 'suspect'; end if;
  if coalesce((pay_auto.setting('auto_enabled'))::text::boolean,false) is not true then
    update pay_auto.notifs set status='review',request_id=r.id,note='auto off' where id=n.id; return 'review'; end if;
  lim:=(pay_auto.setting('approval_limit_paisa'))::text::bigint; nlim:=(pay_auto.setting('notif_limit_paisa'))::text::bigint;
  if n.paisa>nlim or ((pay_auto.setting('approval_on'))::text::boolean and n.paisa>lim) then return 'wait'; end if;   -- big amounts wait for the SMS path
  perform pay_auto.credit_notif(n.id,r.id);
  return 'credited';
end $$;

-- SMS side: Nagad SMS carries the sender number. If the request has a number it must agree; a payment already credited by notification to ANOTHER request is flagged.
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
        update public.cash_requests set auto_state='id_mismatch' where id=other; return 'suspect'; end if;
    end if;
    update pay_auto.sms set status='unmatched' where id=s.id; return 'unmatched';
  end if;
  if r.status<>'pending' then
    update pay_auto.sms set status='used',request_id=r.id,note='request already processed' where id=s.id;
    return 'used';
  end if;
  why:=null;
  if s.sms_time < (select d.created_at from pay_auto.devices d where d.id=s.device_id) then why:='before phone start';
  elsif r.from_number is not null and s.sender_no is not null and r.from_number<>s.sender_no then why:='sender number differs';
  elsif exists(select 1 from pay_auto.notifs y where y.status='credited' and y.method=s.method and y.from_number=coalesce(s.sender_no,r.from_number) and y.paisa=s.paisa
               and y.request_id<>r.id and y.notif_time between s.sms_time-interval '30 minutes' and s.sms_time+interval '30 minutes') then why:='already credited via notification';
  elsif exists(select 1 from public.cash_requests a where a.user_id=r.user_id and a.kind='deposit' and a.status='approved'
                 and a.id<>r.id and a.paisa=s.paisa and a.reviewed_at>=s.sms_time and a.created_at>=s.sms_time-interval '6 hours'
                 and not exists(select 1 from pay_auto.sms x where x.request_id=a.id and x.status='credited')
                 and not exists(select 1 from pay_auto.notifs y where y.request_id=a.id and y.status='credited')) then why:='possible already added';
  elsif s.sms_time < r.created_at - interval '6 hours' or s.sms_time > now()+interval '5 minutes' then why:='time mismatch';
  elsif s.paisa<>r.paisa then why:='amount mismatch';
  elsif s.balance_paisa is not null and (s.balance_paisa < s.paisa or (
      exists(select 1 from pay_auto.balances b where b.method=s.method and b.sms_time between s.sms_time-interval '14 days' and s.sms_time
             and not (b.balance_paisa=s.balance_paisa and b.sms_time=s.sms_time))
      and not exists(select 1 from pay_auto.balances b where b.method=s.method and b.balance_paisa=s.balance_paisa-s.paisa
             and b.sms_time between s.sms_time-interval '14 days' and s.sms_time+interval '1 minute'))) then why:='balance mismatch';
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

-- GUEST (new, 4 args). Nagad needs the sending number. The 3-arg version from 101 stays for old app versions.
create or replace function public.pay_submit_trx(p_request uuid,p_method text,p_trx text,p_from text) returns text
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); t text:=pay_auto.canon(p_trx); num text:=pay_auto.num(p_from); r public.cash_requests%rowtype; sid bigint; res text; nid bigint;
begin
  if actor is null then raise exception 'login required' using errcode='42501'; end if;
  if p_method not in('bkash','nagad','rocket') or t !~ '^[A-Z0-9]{6,20}$' then return 'invalid'; end if;
  if p_method='nagad' and num !~ '^01[0-9]{9}$' then return 'need_number'; end if;
  if (select count(*) from pay_auto.attempts where user_id=actor and at>now()-interval '10 minutes')>=5
     or (select count(*) from pay_auto.attempts where user_id=actor and at>now()-interval '24 hours')>=15 then return 'locked'; end if;
  insert into pay_auto.attempts(user_id) values(actor);
  select * into r from public.cash_requests where id=p_request and user_id=actor and kind='deposit' for update;
  if not found or r.status<>'pending' then return 'invalid'; end if;
  if exists(select 1 from public.cash_requests where trx_method=p_method and trx_id=t and id<>r.id) then return 'used'; end if;
  update public.cash_requests set trx_method=p_method,trx_id=t,trx_at=now(),auto_state='waiting',from_number=case when p_method='nagad' then num end where id=r.id;
  select id into sid from pay_auto.sms where method=p_method and trx_id=t;
  if sid is not null then res:=pay_auto.try_match(sid); if res='credited' then return 'credited'; end if; end if;
  if p_method='nagad' then
    for nid in select n.id from pay_auto.notifs n where n.method='nagad' and n.from_number=num and n.paisa=r.paisa and n.status in('new','review','suspect')
               order by n.notif_time desc limit 3 loop
      if pay_auto.try_match_notif(nid)='credited' then return 'credited'; end if;
    end loop;
  end if;
  return 'waiting';
end $$;
revoke all on function public.pay_submit_trx(uuid,text,text,text) from public,anon;
grant execute on function public.pay_submit_trx(uuid,text,text,text) to authenticated;

-- Ingest: SMS items may carry sender_no; notification items ('type':'notif') are stored and matched.
create or replace function pay_auto.ingest(p_token_hash text,p_items jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare d pay_auto.devices%rowtype; it jsonb; sid bigint; nid bigint; n int:=0; c int:=0; fn text;
begin
  select * into d from pay_auto.devices where token_hash=p_token_hash and active;
  if not found then raise exception 'bad device' using errcode='42501'; end if;
  update pay_auto.devices set last_seen=now() where id=d.id;
  for it in select * from jsonb_array_elements(coalesce(p_items,'[]')) loop
    if nullif(it->>'balance','') is not null then
      insert into pay_auto.balances(method,balance_paisa,sms_time) values(it->>'method',(it->>'balance')::bigint,(it->>'time')::timestamptz) on conflict do nothing;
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
    insert into pay_auto.sms(device_id,method,trx_id,paisa,from_number,balance_paisa,sms_time,raw,sender_no)
    values(d.id,it->>'method',pay_auto.canon(it->>'trx'),(it->>'paisa')::bigint,it->>'from',nullif(it->>'balance','')::bigint,
           (it->>'time')::timestamptz,left(it->>'raw',600),nullif(pay_auto.num(it->>'sender_no'),''))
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
  return jsonb_build_object('saved',n,'credited',c,
    'waiting',(select count(*) from public.cash_requests where kind='deposit' and status='pending' and auto_state='waiting' and trx_at>now()-interval '30 minutes'));
end $$;

-- A hand approval uses up the matching SMS AND notification
create or replace function pay_auto.on_manual_deposit() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  begin
    update pay_auto.sms set status='used',request_id=new.id,note='manual approval'
     where id=(select x.id from pay_auto.sms x where x.status in('new','unmatched','review','suspect') and x.method=new.method and x.paisa=new.paisa
               and x.sms_time between new.created_at-interval '6 hours' and coalesce(new.reviewed_at,now())+interval '10 minutes'
               order by abs(extract(epoch from x.sms_time-new.created_at)) limit 1);
    update pay_auto.notifs set status='used',request_id=new.id,note='manual approval'
     where id=(select y.id from pay_auto.notifs y where y.status in('new','review','suspect') and y.method=new.method and y.paisa=new.paisa
               and (new.from_number is null or y.from_number=new.from_number)
               and y.notif_time between new.created_at-interval '6 hours' and coalesce(new.reviewed_at,now())+interval '10 minutes'
               order by abs(extract(epoch from y.notif_time-new.created_at)) limit 1);
  exception when others then null;
  end;
  return new;
end $$;

-- Admin held list also shows notifications waiting/flagged
create or replace function public.admin_pay_auto_get() returns jsonb
language plpgsql security definer set search_path='' as $$
begin perform admin_core.require('payouts.read');
  return jsonb_build_object(
   'settings',(select jsonb_object_agg(key,value) from pay_auto.settings),
   'devices',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'label',label,'last_seen',last_seen,'active',active)),'[]') from pay_auto.devices),
   'today',(select coalesce(jsonb_agg(jsonb_build_object('method',method,'total',t,'n',n)),'[]') from
      (select method,sum(paisa) t,count(*) n from (select method,paisa from pay_auto.sms where status='credited' and received_at>=date_trunc('day',now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka'
        union all select method,paisa from pay_auto.notifs where status='credited' and received_at>=date_trunc('day',now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka') u group by 1) x),
   'held',(select coalesce(jsonb_agg(h order by (h->>'at') desc),'[]') from (
      select jsonb_build_object('sms_id',id,'method',method,'trx',trx_id,'paisa',paisa,'note',note,'request_id',request_id,'at',sms_time) h from pay_auto.sms where status in('review','suspect')
      union all select jsonb_build_object('sms_id',null,'method',method,'trx',from_number,'paisa',paisa,'note',note,'request_id',request_id,'at',notif_time) from pay_auto.notifs where status in('review','suspect')) z),
   'orphans',(select coalesce(jsonb_agg(jsonb_build_object('sms_id',id,'method',method,'trx',trx_id,'paisa',paisa,'at',sms_time) order by id desc),'[]') from (select * from pay_auto.sms where status='unmatched' order by id desc limit 50) o));
end $$;
revoke all on all functions in schema pay_auto from public,anon,authenticated;
revoke all on function public.admin_pay_auto_get() from public,anon; grant execute on function public.admin_pay_auto_get() to authenticated;
