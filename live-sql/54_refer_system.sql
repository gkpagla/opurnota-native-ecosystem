-- 54_refer_system.sql — one-level lifetime refer system (GK 2026-12-27).
-- Paste in the LIVE Supabase SQL Editor. Safe to run twice. Does NOT change any billing function:
-- the bonus is paid by a trigger on cash_ledger that never lets an error reach the call.
-- Rollback: live-sql/54_refer_system_rollback.sql
--
-- Rules:
--  * Every user has one 6-digit code (same code for the Guest link and the Listener link).
--  * A referred user is linked once (link or menu). Users cannot change/remove it. Only admin can (reason + audit).
--  * Guest code -> Guest registrations only. Listener code -> Guest or Listener registrations.
--  * Only new accounts (<= claim_days, no paid call yet) can be linked.
--  * After every paid call: referrer of the Guest and referrer of the Listener each get rate_bps (10%) of the
--    PLATFORM income of that call, paid into their wallet at once. Nothing is cut from Guest or Listener.
--    No bonus on paid messages, free calls (no platform income) or when the call is refunded to nothing.
--  * Users never see the platform income; only admin RPCs return it.

create schema if not exists refer;
revoke all on schema refer from public, anon, authenticated;

create table if not exists refer.settings (
  id boolean primary key default true check (id),
  enabled boolean not null default true,
  rate_bps integer not null default 1000 check (rate_bps between 0 and 5000),
  claim_days integer not null default 7 check (claim_days between 0 and 365)
);
insert into refer.settings default values on conflict do nothing;

create table if not exists refer.codes (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  code text not null unique check (code ~ '^[0-9]{6}$')
);

create table if not exists refer.links (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  referrer_id uuid not null references public.profiles(id) on delete cascade,
  via text not null check (via in ('link', 'menu', 'admin')),
  created_at timestamptz not null default now(),
  check (user_id <> referrer_id)
);
create index if not exists refer_links_referrer on refer.links (referrer_id);

create table if not exists refer.bonus (
  id uuid primary key default gen_random_uuid(),
  source uuid not null,                       -- the call (cash_dispatches.id)
  referrer_id uuid not null,
  referred_id uuid not null,
  referred_role text not null check (referred_role in ('a', 'b')),
  paisa bigint not null check (paisa > 0),
  platform_paisa bigint not null,             -- ADMIN ONLY. Never returned to users.
  created_at timestamptz not null default now(),
  reversed_paisa bigint not null default 0,
  reversed_at timestamptz,
  reversed_by uuid,
  reversed_reason text,
  unique (source, referred_id)
);
create index if not exists refer_bonus_referrer on refer.bonus (referrer_id, created_at desc);

create table if not exists refer.withdrawals (
  request_id uuid primary key references public.cash_requests(id) on delete cascade,
  user_id uuid not null,
  paisa bigint not null check (paisa > 0)
);

create table if not exists refer.audit (
  id bigserial primary key,
  at timestamptz not null default now(),
  admin_id uuid,
  action text not null,
  subject uuid,
  reason text,
  details jsonb
);

create table if not exists refer.errors (
  id bigserial primary key,
  at timestamptz not null default now(),
  source uuid,
  message text
);

alter table refer.settings enable row level security;
alter table refer.codes enable row level security;
alter table refer.links enable row level security;
alter table refer.bonus enable row level security;
alter table refer.withdrawals enable row level security;
alter table refer.audit enable row level security;
alter table refer.errors enable row level security;
revoke all on all tables in schema refer from public, anon, authenticated;
revoke all on all sequences in schema refer from public, anon, authenticated;

-- ---------------------------------------------------------------- helpers
create or replace function refer.code_of(p_user uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare c text; n int := 0;
begin
  select code into c from refer.codes where user_id = p_user;
  if found then return c; end if;
  loop
    c := (100000 + floor(random() * 900000))::int::text;
    begin
      insert into refer.codes(user_id, code) values (p_user, c);
      return c;
    exception when unique_violation then
      select code into c from refer.codes where user_id = p_user;
      if found then return c; end if;
      n := n + 1;
      if n > 40 then raise exception 'refer_code_busy'; end if;
    end;
  end loop;
end $$;

-- Common checks for linking user p_user under the owner of p_code. Returns the referrer id.
create or replace function refer.check_link(p_user uuid, p_code text, p_new_only boolean) returns uuid
language plpgsql security definer set search_path = '' as $$
declare owner uuid; my_role text; owner_role text; s refer.settings; created timestamptz;
begin
  select * into s from refer.settings;
  select role, created_at into my_role, created from public.profiles where id = p_user;
  if my_role is null or my_role not in ('a', 'b') then raise exception 'refer_not_allowed'; end if;
  select user_id into owner from refer.codes where code = btrim(coalesce(p_code, ''));
  if owner is null then raise exception 'refer_invalid_code'; end if;
  if owner = p_user then raise exception 'refer_own_code'; end if;
  select role into owner_role from public.profiles where id = owner;
  if owner_role is null then raise exception 'refer_invalid_code'; end if;
  if owner_role = 'a' and my_role = 'b' then raise exception 'refer_guest_code_for_listener'; end if;
  if exists (select 1 from refer.links where user_id = owner and referrer_id = p_user) then raise exception 'refer_circular'; end if;
  if p_new_only then
    if created < now() - make_interval(days => s.claim_days) then raise exception 'refer_account_too_old'; end if;
    if exists (select 1 from public.cash_ledger where user_id = p_user and kind in ('charge', 'earning')) then
      raise exception 'refer_account_too_old';
    end if;
  end if;
  return owner;
end $$;

-- ---------------------------------------------------------------- bonus on every paid call
create or replace function refer.on_platform_income() returns trigger
language plpgsql security definer set search_path = '' as $$
declare s refer.settings; d record; party record; ref uuid; amt bigint; bid uuid;
begin
  begin
    select * into s from refer.settings;
    if not s.enabled or s.rate_bps <= 0 then return new; end if;
    select caller_id, listener_id into d from public.cash_dispatches where id = new.source;
    if not found then return new; end if;
    for party in select * from (values (d.caller_id, 'a'), (d.listener_id, 'b')) v(uid, r) where uid is not null loop
      select referrer_id into ref from refer.links where user_id = party.uid;
      if ref is null then continue; end if;
      amt := floor(new.paisa::numeric * s.rate_bps / 10000);
      if amt <= 0 then continue; end if;
      bid := gen_random_uuid();
      insert into refer.bonus(id, source, referrer_id, referred_id, referred_role, paisa, platform_paisa)
        values (bid, new.source, ref, party.uid, party.r, amt, new.paisa)
        on conflict (source, referred_id) do nothing;
      if found then
        perform support_private.cash_post(ref, 'bonus', amt, bid, 'রেফার বোনাস');
        perform support_private.cash_post(null, 'platform', -amt, bid, 'রেফার বোনাস (প্ল্যাটফর্মের অংশ থেকে)');
      end if;
    end loop;
  exception when others then
    insert into refer.errors(source, message) values (new.source, sqlerrm);
  end;
  return new;
end $$;

drop trigger if exists refer_on_platform_income on public.cash_ledger;
create trigger refer_on_platform_income after insert on public.cash_ledger
  for each row when (new.kind = 'platform' and new.user_id is null and new.paisa > 0)
  execute function refer.on_platform_income();

-- ---------------------------------------------------------------- user RPCs (nothing here returns platform income)
create or replace function public.refer_preview(p_code text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare owner uuid; n text; r text;
begin
  select user_id into owner from refer.codes where code = btrim(coalesce(p_code, ''));
  if owner is null or not (select enabled from refer.settings) then return jsonb_build_object('valid', false); end if;
  select nickname, role into n, r from public.profiles where id = owner;
  return jsonb_build_object('valid', true, 'name', n, 'role', r);
end $$;

create or replace function public.refer_claim(p_code text, p_via text default 'link') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); owner uuid; n text;
begin
  if me is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if not (select enabled from refer.settings) then raise exception 'refer_disabled'; end if;
  if exists (select 1 from refer.links where user_id = me) then raise exception 'refer_already_linked'; end if;
  owner := refer.check_link(me, p_code, true);
  insert into refer.links(user_id, referrer_id, via) values (me, owner, case when p_via = 'menu' then 'menu' else 'link' end);
  select nickname into n from public.profiles where id = owner;
  return jsonb_build_object('ok', true, 'name', n);
end $$;

create or replace function public.refer_my() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); my_role text; s refer.settings; ref uuid; refname text; since timestamptz;
  created timestamptz; today date := (now() at time zone 'Asia/Dhaka')::date;
  t_today bigint; t_month bigint; t_all bigint; gcount int; lcount int; wallet bigint; withdrawn bigint; avail bigint; can_set boolean;
begin
  if me is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  select role, created_at into my_role, created from public.profiles where id = me;
  select * into s from refer.settings;
  select l.referrer_id, l.created_at, p.nickname into ref, since, refname
    from refer.links l join public.profiles p on p.id = l.referrer_id where l.user_id = me;
  select coalesce(sum(case when (created_at at time zone 'Asia/Dhaka')::date = today then paisa - reversed_paisa end), 0),
         coalesce(sum(case when date_trunc('month', created_at at time zone 'Asia/Dhaka') = date_trunc('month', now() at time zone 'Asia/Dhaka') then paisa - reversed_paisa end), 0),
         coalesce(sum(paisa - reversed_paisa), 0)
    into t_today, t_month, t_all from refer.bonus where referrer_id = me;
  select count(*) filter (where p.role = 'a'), count(*) filter (where p.role = 'b') into gcount, lcount
    from refer.links l join public.profiles p on p.id = l.user_id where l.referrer_id = me;
  if my_role = 'a' then
    select coalesce(balance_paisa, 0) into wallet from public.cash_wallets where user_id = me;
    select coalesce(sum(w.paisa), 0) into withdrawn from refer.withdrawals w
      join public.cash_requests r on r.id = w.request_id where w.user_id = me and r.status <> 'rejected';
    avail := greatest(0, least(coalesce(wallet, 0), t_all - withdrawn));
  end if;
  can_set := ref is null and s.enabled and created >= now() - make_interval(days => s.claim_days)
    and not exists (select 1 from public.cash_ledger where user_id = me and kind in ('charge', 'earning'));
  return jsonb_build_object('enabled', s.enabled, 'role', my_role, 'code', refer.code_of(me),
    'referrer', case when ref is null then null else jsonb_build_object('name', refname, 'since', since) end,
    'can_set', can_set, 'today_paisa', t_today, 'month_paisa', t_month, 'total_paisa', t_all,
    'guests', gcount, 'listeners', lcount, 'withdrawable_paisa', case when my_role = 'a' then avail end);
end $$;

create or replace function public.refer_history(p_offset integer default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'name', q.nickname, 'role', q.referred_role,
      'at', q.created_at, 'paisa', q.paisa - q.reversed_paisa, 'reversed', q.reversed_at is not null) order by q.created_at desc, q.id)
    from (select b.id, p.nickname, b.referred_role, b.created_at, b.paisa, b.reversed_paisa, b.reversed_at
      from refer.bonus b left join public.profiles p on p.id = b.referred_id
      where b.referrer_id = me order by b.created_at desc, b.id limit 50 offset greatest(0, p_offset)) q), '[]'::jsonb);
end $$;

-- Guest: withdraw ONLY referral earnings (deposits can never be withdrawn). Same request table and admin flow as Listener withdrawals.
create or replace function public.refer_withdraw(p_id uuid, p_paisa bigint, p_method text, p_account text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); my_role text; info jsonb; created uuid; account_number text := btrim(p_account);
begin
  if me is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  select role into my_role from public.profiles where id = me;
  if my_role is distinct from 'a' or support_private.is_blocked(me) then raise exception 'Cash request not available' using errcode = '42501'; end if;
  if p_id is null or p_paisa is null or p_paisa < 10000 or p_paisa > 100000000 or p_method is null
     or p_method not in ('bkash', 'nagad', 'rocket') or account_number is null or account_number !~ '^[0-9]{6,20}$' then
    raise exception 'Invalid withdrawal details';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(me::text, 54));
  info := public.refer_my();
  if p_paisa > coalesce((info->>'withdrawable_paisa')::bigint, 0) then raise exception 'refer_not_enough'; end if;
  insert into public.cash_requests(id, user_id, kind, paisa, method, account, due_on)
    values (p_id, me, 'withdrawal', p_paisa, p_method, account_number,
            support_private.next_payout_day((now() at time zone 'Asia/Dhaka')::date))
    on conflict (id) do nothing returning id into created;
  if created is null then
    if exists (select 1 from public.cash_requests r where r.id = p_id and r.user_id = me and r.kind = 'withdrawal'
               and r.paisa = p_paisa and r.method = p_method and r.account = account_number) then return p_id; end if;
    raise exception 'Request reference already used';
  end if;
  insert into refer.withdrawals(request_id, user_id, paisa) values (p_id, me, p_paisa);
  perform support_private.cash_post(me, 'withdrawal', -p_paisa, p_id, 'উত্তোলনের জন্য সংরক্ষিত');
  perform support_private.post(me, null, 'withdrawal',
    support_private.withdrawal_msg(p_paisa, p_method, account_number, (select r.due_on from public.cash_requests r where r.id = p_id)),
    'cash_request:' || p_id::text);
  return created;
end $$;

-- ---------------------------------------------------------------- admin RPCs (platform income is visible ONLY here)
create or replace function public.admin_refer_overview() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare today date := (now() at time zone 'Asia/Dhaka')::date;
begin
  perform admin_core.require('rewards.read');
  return jsonb_build_object('settings', (select to_jsonb(s) from refer.settings s),
    'today_paisa', (select coalesce(sum(paisa - reversed_paisa), 0) from refer.bonus where (created_at at time zone 'Asia/Dhaka')::date = today),
    'month_paisa', (select coalesce(sum(paisa - reversed_paisa), 0) from refer.bonus where date_trunc('month', created_at at time zone 'Asia/Dhaka') = date_trunc('month', now() at time zone 'Asia/Dhaka')),
    'total_paisa', (select coalesce(sum(paisa - reversed_paisa), 0) from refer.bonus),
    'links', (select count(*) from refer.links),
    'guests', (select count(*) from refer.links l join public.profiles p on p.id = l.user_id where p.role = 'a'),
    'listeners', (select count(*) from refer.links l join public.profiles p on p.id = l.user_id where p.role = 'b'),
    'errors', (select count(*) from refer.errors where at > now() - interval '7 days'));
end $$;

create or replace function public.admin_refer_links(p_search text default null, p_offset integer default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare q text := nullif(btrim(coalesce(p_search, '')), '');
begin
  perform admin_core.require('rewards.read');
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc, x.user_id) from (
    select l.user_id, u.nickname as user_name, u.role as user_role, l.referrer_id, r.nickname as referrer_name, r.role as referrer_role,
           l.via, l.created_at, coalesce((select sum(b.paisa - b.reversed_paisa) from refer.bonus b where b.referred_id = l.user_id and b.referrer_id = l.referrer_id), 0) as bonus_paisa
    from refer.links l join public.profiles u on u.id = l.user_id join public.profiles r on r.id = l.referrer_id
    where q is null or u.nickname ilike '%' || q || '%' or r.nickname ilike '%' || q || '%' or u.phone like '%' || q || '%' or r.phone like '%' || q || '%'
       or exists (select 1 from refer.codes c where c.code = q and c.user_id in (l.user_id, l.referrer_id))
    order by l.created_at desc, l.user_id limit 51 offset greatest(0, p_offset)) x), '[]'::jsonb);
end $$;

create or replace function public.admin_refer_bonuses(p_offset integer default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform admin_core.require('rewards.read');
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc, x.id) from (
    select b.id, b.created_at, b.paisa, b.platform_paisa, b.reversed_paisa, b.reversed_reason, b.referred_role,
           rp.nickname as referrer_name, up.nickname as referred_name
    from refer.bonus b left join public.profiles rp on rp.id = b.referrer_id left join public.profiles up on up.id = b.referred_id
    order by b.created_at desc, b.id limit 51 offset greatest(0, p_offset)) x), '[]'::jsonb);
end $$;

create or replace function public.admin_refer_settings(p_enabled boolean, p_rate_bps integer, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := admin_core.require('rewards.manage'); old jsonb;
begin
  if length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'reason_required'; end if;
  if p_rate_bps is null or p_rate_bps < 0 or p_rate_bps > 5000 then raise exception 'invalid_rate'; end if;
  select to_jsonb(s) into old from refer.settings s;
  update refer.settings set enabled = p_enabled, rate_bps = p_rate_bps;
  insert into refer.audit(admin_id, action, reason, details)
    values (actor, 'settings', btrim(p_reason), jsonb_build_object('old', old, 'new', (select to_jsonb(s) from refer.settings s)));
end $$;

-- Admin fixes a mistake: p_code = the new referrer's code, or empty to remove the link.
create or replace function public.admin_refer_set(p_user uuid, p_code text, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := admin_core.require('rewards.manage'); old uuid; owner uuid;
begin
  if length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'reason_required'; end if;
  if not exists (select 1 from public.profiles where id = p_user) then raise exception 'user_not_found'; end if;
  select referrer_id into old from refer.links where user_id = p_user;
  if nullif(btrim(coalesce(p_code, '')), '') is null then
    delete from refer.links where user_id = p_user;
    owner := null;
  else
    owner := refer.check_link(p_user, p_code, false);
    insert into refer.links(user_id, referrer_id, via) values (p_user, owner, 'admin')
      on conflict (user_id) do update set referrer_id = excluded.referrer_id, via = 'admin', created_at = now();
  end if;
  insert into refer.audit(admin_id, action, subject, reason, details)
    values (actor, 'link', p_user, btrim(p_reason), jsonb_build_object('old_referrer', old, 'new_referrer', owner));
end $$;

-- Take a bonus back (e.g. the call was refunded). Takes what the referrer's wallet still holds.
create or replace function public.admin_refer_reverse(p_bonus uuid, p_reason text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare actor uuid := admin_core.require('rewards.manage'); b refer.bonus%rowtype; bal bigint; take bigint; rid uuid := gen_random_uuid();
begin
  if length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'reason_required'; end if;
  select * into b from refer.bonus where id = p_bonus for update;
  if not found then raise exception 'bonus_not_found'; end if;
  if b.reversed_at is not null then raise exception 'already_reversed'; end if;
  select coalesce(balance_paisa, 0) into bal from public.cash_wallets where user_id = b.referrer_id for update;
  take := least(b.paisa, coalesce(bal, 0));
  if take > 0 then
    perform support_private.cash_post(b.referrer_id, 'adjustment', -take, rid, 'রেফার বোনাস ফেরত নেওয়া হয়েছে');
    perform support_private.cash_post(null, 'platform', take, rid, 'রেফার বোনাস ফেরত');
  end if;
  update refer.bonus set reversed_paisa = b.paisa, reversed_at = now(), reversed_by = actor, reversed_reason = btrim(p_reason) where id = p_bonus;
  insert into refer.audit(admin_id, action, subject, reason, details)
    values (actor, 'reverse', b.referrer_id, btrim(p_reason), jsonb_build_object('bonus', p_bonus, 'paisa', b.paisa, 'taken', take));
  return take;
end $$;

-- ---------------------------------------------------------------- grants
revoke all on function public.refer_preview(text), public.refer_claim(text, text), public.refer_my(), public.refer_history(integer),
  public.refer_withdraw(uuid, bigint, text, text), public.admin_refer_overview(), public.admin_refer_links(text, integer),
  public.admin_refer_bonuses(integer), public.admin_refer_settings(boolean, integer, text), public.admin_refer_set(uuid, text, text),
  public.admin_refer_reverse(uuid, text) from public, anon;
grant execute on function public.refer_preview(text) to anon, authenticated;
grant execute on function public.refer_claim(text, text), public.refer_my(), public.refer_history(integer),
  public.refer_withdraw(uuid, bigint, text, text), public.admin_refer_overview(), public.admin_refer_links(text, integer),
  public.admin_refer_bonuses(integer), public.admin_refer_settings(boolean, integer, text), public.admin_refer_set(uuid, text, text),
  public.admin_refer_reverse(uuid, text) to authenticated;
