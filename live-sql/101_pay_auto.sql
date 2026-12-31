-- 101 Auto payment add (bKash/Nagad/Rocket) via SMS. DEFAULT OFF: nothing changes until admin turns it on.
create schema if not exists pay_auto;
revoke all on schema pay_auto from public, anon, authenticated;

create table if not exists pay_auto.settings(
  key text primary key, value jsonb not null, updated_at timestamptz not null default now());
insert into pay_auto.settings(key,value) values
 ('auto_enabled','false'),
 ('approval_on','true'),
 ('approval_limit_paisa','500000'),
 ('methods','{"bkash":{"on":false,"number":""},"nagad":{"on":false,"number":""},"rocket":{"on":false,"number":""}}')
on conflict(key) do nothing;

create table if not exists pay_auto.devices(
  id uuid primary key default gen_random_uuid(), label text not null,
  token_hash text not null unique, active boolean not null default true,
  last_seen timestamptz, created_at timestamptz not null default now());

create table if not exists pay_auto.sms(
  id bigserial primary key, device_id uuid references pay_auto.devices(id),
  method text not null check(method in('bkash','nagad','rocket')),
  trx_id text not null, paisa bigint not null check(paisa>0),
  from_number text, balance_paisa bigint, sms_time timestamptz not null,
  raw text, received_at timestamptz not null default now(),
  status text not null default 'new' check(status in('new','credited','review','unmatched','used','suspect')),
  request_id uuid, note text, unique(method,trx_id));

alter table public.cash_requests add column if not exists trx_method text;
alter table public.cash_requests add column if not exists trx_id text;
alter table public.cash_requests add column if not exists trx_at timestamptz;
alter table public.cash_requests add column if not exists auto_state text;  -- waiting|review|credited|failed

create table if not exists pay_auto.attempts(
  user_id uuid not null, at timestamptz not null default now());
create index if not exists pay_attempts_idx on pay_auto.attempts(user_id,at);

alter table pay_auto.settings enable row level security;
alter table pay_auto.devices enable row level security;
alter table pay_auto.sms enable row level security;
alter table pay_auto.attempts enable row level security;

create or replace function pay_auto.setting(k text) returns jsonb
language sql stable security definer set search_path='' as $$ select value from pay_auto.settings where key=k $$;

-- match one SMS to a waiting deposit; credits only when everything agrees
create or replace function pay_auto.try_match(p_sms bigint) returns text
language plpgsql security definer set search_path='' as $$
declare s pay_auto.sms%rowtype; r public.cash_requests%rowtype; prev_bal bigint; lim bigint;
begin
  select * into s from pay_auto.sms where id=p_sms for update;
  if not found or s.status in('credited','used') then return 'skip'; end if;
  select * into r from public.cash_requests
   where kind='deposit' and trx_method=s.method and trx_id=s.trx_id for update;
  if not found then update pay_auto.sms set status='unmatched' where id=s.id; return 'unmatched'; end if;
  if r.status<>'pending' then   -- already handled by admin: never credit twice
    update pay_auto.sms set status='used',request_id=r.id,note='request already processed' where id=s.id;
    return 'used';
  end if;
  -- time sanity: SMS not older than 2h before the request, not in the future
  if s.sms_time < r.created_at - interval '2 hours' or s.sms_time > now()+interval '5 minutes' then
    update pay_auto.sms set status='suspect',request_id=r.id,note='time mismatch' where id=s.id;
    update public.cash_requests set auto_state='review' where id=r.id; return 'suspect';
  end if;
  -- running balance continuity (same method): flag, never block silently
  if s.balance_paisa is not null then
    select balance_paisa into prev_bal from pay_auto.sms
     where method=s.method and balance_paisa is not null and id<s.id and status in('credited','review','new')
     order by id desc limit 1;
    if prev_bal is not null and prev_bal+s.paisa<>s.balance_paisa then
      update pay_auto.sms set status='suspect',request_id=r.id,note='balance mismatch' where id=s.id;
      update public.cash_requests set auto_state='review' where id=r.id; return 'suspect';
    end if;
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

-- credit: amount ALWAYS comes from the SMS, never from what the user typed
create or replace function pay_auto.credit(p_sms bigint,p_req uuid,p_admin uuid) returns void
language plpgsql security definer set search_path='' as $$
declare s pay_auto.sms%rowtype; r public.cash_requests%rowtype;
begin
  select * into s from pay_auto.sms where id=p_sms for update;
  select * into r from public.cash_requests where id=p_req for update;
  if r.status<>'pending' or s.status in('credited','used') then return; end if;
  update public.cash_requests set paisa=s.paisa,status='approved',method=s.method,ref=s.trx_id,
    reviewed_by=p_admin,reviewed_at=now(),auto_state='credited' where id=r.id;
  perform support_private.cash_post(r.user_id,'deposit',s.paisa,r.id,'যাচাইকৃত টাকা জমা (অটো)');
  update pay_auto.sms set status='credited',request_id=r.id where id=s.id;
  perform support_private.post(r.user_id,NULL,'payment','ওয়ালেটে টাকা যোগ হয়েছে।','cash_review:'||r.id::text);
end $$;

-- GUEST: attach the Transaction ID to own pending deposit. 5 wrong tries / 10 min = short lock.
create or replace function public.pay_submit_trx(p_request uuid,p_method text,p_trx text) returns text
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); t text:=upper(btrim(p_trx)); r public.cash_requests%rowtype; sid bigint; res text;
begin
  if actor is null then raise exception 'login required' using errcode='42501'; end if;
  if p_method not in('bkash','nagad','rocket') or t !~ '^[A-Z0-9]{6,20}$' then return 'invalid'; end if;
  if (select count(*) from pay_auto.attempts where user_id=actor and at>now()-interval '10 minutes')>=5 then return 'locked'; end if;
  insert into pay_auto.attempts(user_id) values(actor);
  select * into r from public.cash_requests where id=p_request and user_id=actor and kind='deposit' for update;
  if not found or r.status<>'pending' then return 'invalid'; end if;
  if exists(select 1 from public.cash_requests where trx_method=p_method and trx_id=t and id<>r.id) then return 'used'; end if;
  update public.cash_requests set trx_method=p_method,trx_id=t,trx_at=now(),auto_state='waiting' where id=r.id;
  select id into sid from pay_auto.sms where method=p_method and trx_id=t;
  if sid is not null then res:=pay_auto.try_match(sid); return case res when 'credited' then 'credited' else 'waiting' end; end if;
  return 'waiting';
end $$;
revoke all on function public.pay_submit_trx(uuid,text,text) from public,anon;
grant execute on function public.pay_submit_trx(uuid,text,text) to authenticated;

-- DEVICE INGEST (called only by the edge function with the service role)
create or replace function pay_auto.ingest(p_token_hash text,p_items jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare d pay_auto.devices%rowtype; it jsonb; sid bigint; n int:=0; c int:=0;
begin
  select * into d from pay_auto.devices where token_hash=p_token_hash and active;
  if not found then raise exception 'bad device' using errcode='42501'; end if;
  update pay_auto.devices set last_seen=now() where id=d.id;
  for it in select * from jsonb_array_elements(coalesce(p_items,'[]')) loop
    insert into pay_auto.sms(device_id,method,trx_id,paisa,from_number,balance_paisa,sms_time,raw)
    values(d.id,it->>'method',upper(it->>'trx'),(it->>'paisa')::bigint,it->>'from',nullif(it->>'balance','')::bigint,
           (it->>'time')::timestamptz,left(it->>'raw',600))
    on conflict(method,trx_id) do nothing returning id into sid;
    if sid is not null then n:=n+1; if pay_auto.try_match(sid)='credited' then c:=c+1; end if; end if;
  end loop;
  return jsonb_build_object('saved',n,'credited',c);
end $$;
revoke all on all functions in schema pay_auto from public,anon,authenticated;

-- ADMIN: settings, list, approve a held one, device status
create or replace function public.admin_pay_auto_get() returns jsonb
language plpgsql security definer set search_path='' as $$
begin perform admin_core.require('payouts.read');
  return jsonb_build_object(
   'settings',(select jsonb_object_agg(key,value) from pay_auto.settings),
   'devices',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'label',label,'last_seen',last_seen,'active',active)),'[]') from pay_auto.devices),
   'today',(select coalesce(jsonb_agg(jsonb_build_object('method',method,'total',t,'n',n)),'[]') from
      (select method,sum(paisa) t,count(*) n from pay_auto.sms where status='credited' and received_at>=date_trunc('day',now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka' group by 1) x),
   'held',(select coalesce(jsonb_agg(jsonb_build_object('sms_id',id,'method',method,'trx',trx_id,'paisa',paisa,'note',note,'request_id',request_id,'at',sms_time) order by id desc),'[]') from pay_auto.sms where status in('review','suspect')),
   'orphans',(select coalesce(jsonb_agg(jsonb_build_object('sms_id',id,'method',method,'trx',trx_id,'paisa',paisa,'at',sms_time) order by id desc),'[]') from (select * from pay_auto.sms where status='unmatched' order by id desc limit 50) o));
end $$;

create or replace function public.admin_pay_auto_set(p_key text,p_value jsonb,p_reason text) returns void
language plpgsql security definer set search_path='' as $$
declare actor uuid:=admin_core.require('payouts.manage');
begin
  if p_key not in('auto_enabled','approval_on','approval_limit_paisa','methods') or nullif(btrim(p_reason),'') is null then raise exception 'invalid' using errcode='22023'; end if;
  insert into pay_auto.settings(key,value) values(p_key,p_value) on conflict(key) do update set value=excluded.value,updated_at=now();
  perform admin_core.write_audit(actor,'pay_auto.setting','pay_auto',p_key,p_reason,'{}'::jsonb,jsonb_build_object('value',p_value),'rpc');
end $$;

create or replace function public.admin_pay_auto_approve(p_sms bigint,p_reason text) returns void
language plpgsql security definer set search_path='' as $$
declare actor uuid:=admin_core.require('payouts.manage'); s pay_auto.sms%rowtype;
begin
  select * into s from pay_auto.sms where id=p_sms and status in('review','suspect') and request_id is not null for update;
  if not found or nullif(btrim(p_reason),'') is null then raise exception 'invalid' using errcode='22023'; end if;
  perform pay_auto.credit(s.id,s.request_id,actor);
  perform admin_core.write_audit(actor,'pay_auto.approve','deposit',s.request_id::text,p_reason,'{}'::jsonb,jsonb_build_object('paisa',s.paisa,'trx',s.trx_id),'rpc');
end $$;

-- ADMIN: create a device (returns the secret token ONCE; only its hash is stored)
create or replace function public.admin_pay_auto_device_new(p_label text) returns text
language plpgsql security definer set search_path=extensions,public as $$
declare actor uuid:=admin_core.require('payouts.manage'); tok text:=encode(gen_random_bytes(24),'hex');
begin
  insert into pay_auto.devices(label,token_hash) values(left(p_label,40),encode(digest(tok,'sha256'),'hex'));
  perform admin_core.write_audit(actor,'pay_auto.device','device',p_label,'new device','{}'::jsonb,'{}'::jsonb,'rpc');
  return tok;
end $$;
revoke all on function public.admin_pay_auto_get(),public.admin_pay_auto_set(text,jsonb,text),public.admin_pay_auto_approve(bigint,text),public.admin_pay_auto_device_new(text) from public,anon;
grant execute on function public.admin_pay_auto_get(),public.admin_pay_auto_set(text,jsonb,text),public.admin_pay_auto_approve(bigint,text),public.admin_pay_auto_device_new(text) to authenticated;

-- MANY numbers: each number has its own method + on/off. Turning one off never stops reading its SMS.
create table if not exists pay_auto.numbers(
  id uuid primary key default gen_random_uuid(),
  method text not null check(method in('bkash','nagad','rocket')),
  number text not null check(number ~ '^[0-9+ -]{6,20}$'), label text,
  on_ boolean not null default true, created_at timestamptz not null default now(),
  unique(method,number));
alter table pay_auto.numbers enable row level security;

create or replace function public.admin_pay_auto_number_set(p_id uuid,p_method text,p_number text,p_on boolean,p_remove boolean,p_reason text) returns uuid
language plpgsql security definer set search_path='' as $$
declare actor uuid:=admin_core.require('payouts.manage'); rid uuid;
begin
  if nullif(btrim(p_reason),'') is null then raise exception 'invalid' using errcode='22023'; end if;
  if p_remove then delete from pay_auto.numbers where id=p_id; rid:=p_id;
  elsif p_id is null then insert into pay_auto.numbers(method,number,on_) values(p_method,btrim(p_number),coalesce(p_on,true)) returning id into rid;
  else update pay_auto.numbers set on_=coalesce(p_on,on_) where id=p_id returning id into rid; end if;
  perform admin_core.write_audit(actor,'pay_auto.number','number',coalesce(rid::text,''),p_reason,'{}'::jsonb,jsonb_build_object('method',p_method,'on',p_on,'remove',p_remove),'rpc');
  return rid;
end $$;

-- GUEST: only the ON numbers, and only while auto is enabled (else old Add Money page is shown)
create or replace function public.pay_auto_public() returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('enabled',coalesce((pay_auto.setting('auto_enabled'))::text::boolean,false),
    'numbers',case when coalesce((pay_auto.setting('auto_enabled'))::text::boolean,false) then
      (select coalesce(jsonb_agg(jsonb_build_object('method',method,'number',number) order by method),'[]') from pay_auto.numbers where on_) else '[]'::jsonb end) $$;

create or replace function public.admin_pay_auto_numbers() returns jsonb
language plpgsql security definer set search_path='' as $$
begin perform admin_core.require('payouts.read');
  return (select coalesce(jsonb_agg(jsonb_build_object('id',id,'method',method,'number',number,'on',on_) order by method,number),'[]') from pay_auto.numbers); end $$;
revoke all on function public.admin_pay_auto_number_set(uuid,text,text,boolean,boolean,text),public.pay_auto_public(),public.admin_pay_auto_numbers() from public,anon;
grant execute on function public.admin_pay_auto_number_set(uuid,text,text,boolean,boolean,text),public.pay_auto_public(),public.admin_pay_auto_numbers() to authenticated;

-- Edge function entry points (service role only; pay_auto schema stays unexposed)
create or replace function public.pay_auto_ingest(p_token_hash text,p_items jsonb) returns jsonb
language sql security definer set search_path='' as $$ select pay_auto.ingest(p_token_hash,p_items) $$;
create or replace function public.pay_auto_formats() returns jsonb
language sql stable security definer set search_path='' as $$ select pay_auto.setting('formats') $$;
revoke all on function public.pay_auto_ingest(text,jsonb),public.pay_auto_formats() from public,anon,authenticated;
grant execute on function public.pay_auto_ingest(text,jsonb),public.pay_auto_formats() to service_role;
