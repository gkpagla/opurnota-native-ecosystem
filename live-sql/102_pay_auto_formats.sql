-- 102 Real bKash/Rocket formats: O/0-safe IDs, balance chain from ALL balance SMS (so the owner spending money never flags a real payment),
-- amount + time must fit the user's own request, stronger guess lock. Run after 101. Auto stays OFF until admin turns it on.
create table if not exists pay_auto.balances(
  id bigserial primary key, method text not null check(method in('bkash','nagad','rocket')),
  balance_paisa bigint not null, sms_time timestamptz not null, unique(method,balance_paisa,sms_time));
alter table pay_auto.balances enable row level security;

create or replace function pay_auto.canon(t text) returns text
language sql immutable set search_path='' as $$ select translate(regexp_replace(upper(coalesce(t,'')),'[^A-Z0-9]','','g'),'O','0') $$;
-- IDs already stored by 101 (none in live yet, but keep it safe)
update pay_auto.sms set trx_id=pay_auto.canon(trx_id) where trx_id<>pay_auto.canon(trx_id);
update public.cash_requests set trx_id=pay_auto.canon(trx_id) where trx_id is not null and trx_id<>pay_auto.canon(trx_id);

create or replace function pay_auto.try_match(p_sms bigint) returns text
language plpgsql security definer set search_path='' as $$
declare s pay_auto.sms%rowtype; r public.cash_requests%rowtype; lim bigint; why text;
begin
  select * into s from pay_auto.sms where id=p_sms for update;
  if not found or s.status in('credited','used') then return 'skip'; end if;
  select * into r from public.cash_requests
   where kind='deposit' and trx_method=s.method and trx_id=s.trx_id for update;
  if not found then update pay_auto.sms set status='unmatched' where id=s.id; return 'unmatched'; end if;
  if r.status<>'pending' then
    update pay_auto.sms set status='used',request_id=r.id,note='request already processed' where id=s.id;
    return 'used';
  end if;
  why:=null;
  if s.sms_time < r.created_at - interval '6 hours' or s.sms_time > now()+interval '5 minutes' then why:='time mismatch';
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

create or replace function public.pay_submit_trx(p_request uuid,p_method text,p_trx text) returns text
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); t text:=pay_auto.canon(p_trx); r public.cash_requests%rowtype; sid bigint; res text;
begin
  if actor is null then raise exception 'login required' using errcode='42501'; end if;
  if p_method not in('bkash','nagad','rocket') or t !~ '^[A-Z0-9]{6,20}$' then return 'invalid'; end if;
  -- guess lock: 5 tries / 10 min, and 15 tries / 24 h (Rocket IDs are plain numbers)
  if (select count(*) from pay_auto.attempts where user_id=actor and at>now()-interval '10 minutes')>=5
     or (select count(*) from pay_auto.attempts where user_id=actor and at>now()-interval '24 hours')>=15 then return 'locked'; end if;
  insert into pay_auto.attempts(user_id) values(actor);
  select * into r from public.cash_requests where id=p_request and user_id=actor and kind='deposit' for update;
  if not found or r.status<>'pending' then return 'invalid'; end if;
  if exists(select 1 from public.cash_requests where trx_method=p_method and trx_id=t and id<>r.id) then return 'used'; end if;
  update public.cash_requests set trx_method=p_method,trx_id=t,trx_at=now(),auto_state='waiting' where id=r.id;
  select id into sid from pay_auto.sms where method=p_method and trx_id=t;
  if sid is not null then res:=pay_auto.try_match(sid); return case res when 'credited' then 'credited' else 'waiting' end; end if;
  return 'waiting';
end $$;

create or replace function pay_auto.ingest(p_token_hash text,p_items jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare d pay_auto.devices%rowtype; it jsonb; sid bigint; n int:=0; c int:=0;
begin
  select * into d from pay_auto.devices where token_hash=p_token_hash and active;
  if not found then raise exception 'bad device' using errcode='42501'; end if;
  update pay_auto.devices set last_seen=now() where id=d.id;
  -- pass 1: remember EVERY balance seen (payments and other messages), so the balance chain is complete before matching
  for it in select * from jsonb_array_elements(coalesce(p_items,'[]')) loop
    if nullif(it->>'balance','') is not null then
      insert into pay_auto.balances(method,balance_paisa,sms_time) values(it->>'method',(it->>'balance')::bigint,(it->>'time')::timestamptz) on conflict do nothing;
    end if;
  end loop;
  -- pass 2: payments
  for it in select * from jsonb_array_elements(coalesce(p_items,'[]')) loop
    continue when coalesce(it->>'type','pay')<>'pay';
    insert into pay_auto.sms(device_id,method,trx_id,paisa,from_number,balance_paisa,sms_time,raw)
    values(d.id,it->>'method',pay_auto.canon(it->>'trx'),(it->>'paisa')::bigint,it->>'from',nullif(it->>'balance','')::bigint,
           (it->>'time')::timestamptz,left(it->>'raw',600))
    on conflict(method,trx_id) do nothing returning id into sid;
    if sid is not null then n:=n+1; if pay_auto.try_match(sid)='credited' then c:=c+1; end if; end if;
  end loop;
  -- out-of-order SMS: a payment flagged only for a balance gap is re-checked now that more balances are known
  for sid in select id from pay_auto.sms where status='suspect' and note='balance mismatch' and received_at>now()-interval '24 hours' loop
    if pay_auto.try_match(sid)='credited' then c:=c+1; end if;
  end loop;
  return jsonb_build_object('saved',n,'credited',c,
    'waiting',(select count(*) from public.cash_requests where kind='deposit' and status='pending' and auto_state='waiting' and trx_at>now()-interval '30 minutes'));
end $$;
revoke all on all functions in schema pay_auto from public,anon,authenticated;
