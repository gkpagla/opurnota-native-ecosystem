-- Full Friendly Session ("Full Friendly Session"): fixed-price, fixed-length VIDEO session that rings only admin-selected Listeners.
-- NOT applied anywhere yet. Needs 31/32 not required. Does not change the normal audio/video call rules or rates.
-- Money (no coins): Guest pays admin's session price in taka; Listener earns their set amount by connected SECOND; platform keeps the rest.
--   full       : whole price charged when media connects (never before). Guest ends early = no refund (platform rule).
--   per_minute : price/minutes per STARTED minute, charged when the session closes; call stops at the session length.
-- Listener pay (both modes) = listener_paisa * connected_seconds / session_seconds, capped at the session length.
-- Full mode refund (one 'refund' ledger row per call): the unused part, price * unused_seconds / session_seconds, is returned
-- when the Listener ended the call, or the Listener's connection was lost, or the system closed it. NOT returned when the Guest
-- ended the call, or the Guest's connection was lost, or the session ran its full length.
--   Who ended it is inferred (the live functions do not record it): if the call was closed late by the heartbeat sweep, the side
--   whose last signal is older lost the connection; otherwise the signed-in caller of cash_end_call ended it; no signed-in user = system.
--   Listener pay is by connected seconds from the Listener total; platform keeps (price - refund - Listener pay): the sum is always zero.
-- Rollback: update support_private.fs_sessions set active=false (hides it; nothing else changes). Full removal: re-create
-- cash_close / cash_confirm_call from the previous migration, then drop the fs_* functions, tables and dispatch columns.

create table if not exists support_private.fs_sessions (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 60),
  seconds int not null check (seconds between 300 and 14400 and seconds % 60 = 0),
  guest_paisa int not null check (guest_paisa > 0),
  listener_paisa int not null check (listener_paisa >= 0 and listener_paisa <= guest_paisa),
  charge_mode text not null check (charge_mode in ('full', 'per_minute')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists support_private.fs_listeners (
  user_id uuid primary key references public.profiles(id),
  added_at timestamptz not null default now()
);
alter table support_private.fs_sessions enable row level security;
alter table support_private.fs_listeners enable row level security;
revoke all on support_private.fs_sessions, support_private.fs_listeners from public, anon, authenticated;

alter table public.cash_dispatches
  add column if not exists fs_session_id uuid,
  add column if not exists fs_name text,
  add column if not exists fs_mode text,
  add column if not exists fs_seconds int,
  add column if not exists fs_guest_paisa int,
  add column if not exists fs_listener_paisa int;

-- Listeners who can take sessions right now (same readiness rules as a normal video call).
create or replace function support_private.fs_online_listeners(p_guest uuid) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select p.id from support_private.fs_listeners f
    join public.profiles p on p.id = f.user_id and p.role = 'b'
    join public.presence s on s.user_id = p.id
  where s.is_online and not s.is_busy and s.accepts_video
    and not exists (select 1 from support_private.call_answer_reservations r where r.listener_id = p.id and r.hold_until > clock_timestamp())
    and support_private.presence_reachable(p.id, s.last_seen)
    and not support_private.is_blocked(p.id)
    and (p_guest is null or not safety.is_blocked_pair_media(p_guest, p.id, 'video'))
    and not growth.on_break(p.id);
$$;
revoke all on function support_private.fs_online_listeners(uuid) from public, anon, authenticated;

-- Guest: sessions to show on the home card, with how many selected Listeners are online.
create or replace function public.fs_sessions_public() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid(); n int;
begin
  if me is null or not exists (select 1 from public.profiles where id = me and role = 'a') then return '[]'::jsonb; end if;
  select count(*) into n from support_private.fs_online_listeners(me);
  return coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'seconds', s.seconds,
      'guest_paisa', s.guest_paisa, 'charge_mode', s.charge_mode, 'online', n) order by s.guest_paisa, s.seconds)
    from support_private.fs_sessions s where s.active), '[]'::jsonb);
end $$;

-- Guest: start a session (rings only selected, online Listeners).
create or replace function public.fs_start_session(p_session uuid, p_expected_guest_paisa int) returns uuid
language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid(); s support_private.fs_sessions%rowtype; d public.cash_dispatches%rowtype; balance bigint;
begin
  if not exists (select 1 from public.profiles where id = actor and role = 'a') or support_private.is_blocked(actor) then
    raise exception 'Caller access required' using errcode = '42501'; end if;
  select * into s from support_private.fs_sessions where id = p_session and active;
  if not found then raise exception 'Session unavailable'; end if;
  if p_expected_guest_paisa is distinct from s.guest_paisa then raise exception 'Call rate changed'; end if;
  perform pg_advisory_xact_lock(hashtextextended(actor::text, 1));
  perform support_private.cash_reap(actor);
  select * into d from public.cash_dispatches where caller_id = actor and state in ('ringing', 'connected') for update;
  if found then
    if (d.state = 'ringing' and d.expires_at <= clock_timestamp()) or (d.state = 'connected' and
      coalesce(d.stop_at, d.accepted_at + interval '45 seconds') <= clock_timestamp()) then
      perform support_private.cash_close(d.id, clock_timestamp());
    else raise exception 'A call is already active'; end if;
  end if;
  select balance_paisa into balance from public.cash_wallets where user_id = actor;
  if coalesce(balance, 0) < s.guest_paisa then raise exception 'Insufficient cash balance'; end if;
  insert into public.cash_dispatches(caller_id, media, customer_paisa, listener_paisa, fs_session_id, fs_name, fs_mode, fs_seconds, fs_guest_paisa, fs_listener_paisa)
    values (actor, 'video', round(s.guest_paisa * 60.0 / s.seconds)::int, round(s.listener_paisa * 60.0 / s.seconds)::int,
      s.id, s.name, s.charge_mode, s.seconds, s.guest_paisa, s.listener_paisa) returning * into d;
  insert into public.cash_offers(dispatch_id, listener_id, caller_id, media, expires_at)
    select d.id, l, actor, 'video', d.expires_at from support_private.fs_online_listeners(actor) l;
  if not found then raise exception 'No listener available'; end if;
  return d.id;
end $$;

-- Listener: what the ringing session is (name, minutes, what they earn).
create or replace function public.fs_offer_info(p_dispatch uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('name', d.fs_name, 'seconds', d.fs_seconds, 'listener_paisa', d.fs_listener_paisa)
  from public.cash_dispatches d
  where d.id = p_dispatch and d.fs_session_id is not null
    and exists (select 1 from public.cash_offers o where o.dispatch_id = d.id and o.listener_id = auth.uid());
$$;

-- Media connected: charge (full mode) and fix the stop time. Called from cash_confirm_call.
create or replace function support_private.fs_confirm(p_id uuid, p_started timestamptz) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare d public.cash_dispatches%rowtype; bal bigint; secs int;
begin
  select * into strict d from public.cash_dispatches where id = p_id for update;
  select balance_paisa into bal from public.cash_wallets where user_id = d.caller_id for update;
  bal := coalesce(bal, 0);
  if d.fs_mode = 'full' then
    if bal < d.fs_guest_paisa then perform support_private.cash_close(p_id, p_started); return p_started; end if;
    perform support_private.cash_post(d.caller_id, 'charge', -d.fs_guest_paisa, d.id, 'ফুল ফ্রেন্ডলি সেশন চার্জ');
    secs := d.fs_seconds;
  else
    secs := case when bal >= d.fs_guest_paisa then d.fs_seconds
      else (floor(bal * d.fs_seconds::numeric / d.fs_guest_paisa / 60) * 60)::int end;
    if secs < 60 then perform support_private.cash_close(p_id, p_started); return p_started; end if;
  end if;
  update public.cash_dispatches set media_at = p_started, free_seconds = 0, stop_at = p_started + make_interval(secs => secs)
    where id = p_id returning stop_at into d.stop_at;
  return d.stop_at;
end $$;

-- Session closed: Listener earns per second; per_minute Guest is charged per started minute. Called from cash_close.
create or replace function support_private.fs_close(p_id uuid, p_when timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
declare d public.cash_dispatches%rowtype; elapsed int := 0; charge bigint := 0; earning bigint := 0; bal bigint;
  refund bigint := 0; guest_fault boolean;
begin
  select * into strict d from public.cash_dispatches where id = p_id for update;
  if d.state = 'closed' then return; end if;
  if d.media_at is not null then
    elapsed := least(d.fs_seconds, greatest(0, floor(extract(epoch from least(p_when, d.stop_at) - d.media_at))::int));
    earning := round(d.fs_listener_paisa::numeric * elapsed / d.fs_seconds);
    if d.fs_mode = 'full' then
      charge := d.fs_guest_paisa;
      if elapsed < d.fs_seconds - 2 then
        if p_when < clock_timestamp() - interval '5 seconds' and d.caller_seen_at is not null and d.listener_seen_at is not null then
          guest_fault := d.caller_seen_at <= d.listener_seen_at;      -- the side that went quiet first lost the connection
        else
          guest_fault := auth.uid() is not null and auth.uid() = d.caller_id; -- Guest ended; Listener or system = not the Guest's fault
        end if;
        if not guest_fault then
          refund := round(d.fs_guest_paisa::numeric * (d.fs_seconds - elapsed) / d.fs_seconds);
          perform support_private.cash_post(d.caller_id, 'refund', refund, d.id, 'ফুল ফ্রেন্ডলি সেশনের অব্যবহৃত অংশ ফেরত');
        end if;
      end if;
      charge := d.fs_guest_paisa - refund;
    else
      select balance_paisa into bal from public.cash_wallets where user_id = d.caller_id for update;
      charge := least(d.fs_guest_paisa::bigint, coalesce(bal, 0),
        round(d.fs_guest_paisa::numeric * (((elapsed + 59) / 60) * 60) / d.fs_seconds)::bigint);
      perform support_private.cash_post(d.caller_id, 'charge', -charge, d.id, 'ফুল ফ্রেন্ডলি সেশন চার্জ');
    end if;
    earning := least(earning, charge);
    perform support_private.cash_post(d.listener_id, 'earning', earning, d.id, 'সেশন থেকে আয়');
    perform support_private.cash_post(null, 'platform', charge - earning, d.id, 'প্ল্যাটফর্মের অংশ');
  end if;
  if d.call_id is not null then
    update public.calls set ended_at = least(p_when, coalesce(d.stop_at, p_when)), duration_minutes = (elapsed + 59) / 60
      where id = d.call_id and ended_at is null;
    update public.presence set is_busy = false where user_id = d.listener_id;
  end if;
  update public.cash_offers set state = 'closed' where dispatch_id = p_id and state = 'ringing';
  update public.cash_dispatches set state = 'closed', paid_seconds = elapsed, closed_at = p_when where id = p_id;
end $$;
revoke all on function support_private.fs_confirm(uuid, timestamptz), support_private.fs_close(uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.fs_sessions_public(), public.fs_offer_info(uuid) from public, anon;
revoke all on function public.fs_start_session(uuid, int) from public, anon;
grant execute on function public.fs_sessions_public(), public.fs_offer_info(uuid), public.fs_start_session(uuid, int) to authenticated;

-- Hook the two live functions WITHOUT replacing them (keeps any live tweaks such as the 30 s grace).
-- Each patch is anchored on one exact line and fails loudly if that line is not found.
do $$
declare def text;
begin
  def := pg_get_functiondef('support_private.cash_close(uuid,timestamptz)'::regprocedure);
  if def not like '%fs_session_id%' then
    if position(E'  if d.state=''closed'' then return; end if;\n' in def) = 0 then raise exception 'cash_close anchor not found'; end if;
    def := replace(def, E'  if d.state=''closed'' then return; end if;\n',
      E'  if d.state=''closed'' then return; end if;\n  if d.fs_session_id is not null then perform support_private.fs_close(p_id,p_when); return; end if;\n');
    execute def;
  end if;
  def := pg_get_functiondef('public.cash_confirm_call(uuid)'::regprocedure);
  if def not like '%fs_session_id%' then
    if position(E'  started:=clock_timestamp();\n' in def) = 0 then raise exception 'cash_confirm_call anchor not found'; end if;
    def := replace(def, E'  started:=clock_timestamp();\n',
      E'  started:=clock_timestamp();\n  if d.fs_session_id is not null then return support_private.fs_confirm(d.id,started); end if;\n');
    execute def;
  end if;
end $$;

-- ===== Admin =====
create or replace function public.admin_fs_overview() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare actor uuid := admin_core.require('rates.read');
begin
  return jsonb_build_object(
    'sessions', coalesce((select jsonb_agg(to_jsonb(s) - 'updated_at' order by s.created_at) from support_private.fs_sessions s), '[]'::jsonb),
    'listeners', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'nickname', p.nickname, 'selected', f.user_id is not null,
        'online', exists (select 1 from support_private.fs_online_listeners(null) o where o = p.id)) order by (f.user_id is null), p.nickname)
      from public.profiles p left join support_private.fs_listeners f on f.user_id = p.id where p.role = 'b' and p.phone not like 'deleted:%'), '[]'::jsonb));
end $$;

create or replace function public.admin_fs_save_session(p_id uuid, p_name text, p_seconds int, p_guest_paisa int, p_listener_paisa int,
  p_mode text, p_active boolean, p_reason text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare actor uuid := admin_core.require('rates.manage'); rid uuid := p_id;
begin
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required'; end if;
  if p_id is null then
    insert into support_private.fs_sessions(name, seconds, guest_paisa, listener_paisa, charge_mode, active)
      values (btrim(p_name), p_seconds, p_guest_paisa, p_listener_paisa, p_mode, coalesce(p_active, true)) returning id into rid;
  else
    update support_private.fs_sessions set name = btrim(p_name), seconds = p_seconds, guest_paisa = p_guest_paisa,
      listener_paisa = p_listener_paisa, charge_mode = p_mode, active = coalesce(p_active, active), updated_at = now() where id = p_id;
    if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  end if;
  perform admin_core.write_audit(actor, 'fs_session.save', 'fs_session', rid::text, p_reason, null,
    jsonb_build_object('name', p_name, 'seconds', p_seconds, 'guest_paisa', p_guest_paisa, 'listener_paisa', p_listener_paisa, 'mode', p_mode, 'active', p_active), 'rpc');
  return rid;
end $$;

create or replace function public.admin_fs_set_listener(p_user uuid, p_on boolean, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := admin_core.require('rates.manage');
begin
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required'; end if;
  if not exists (select 1 from public.profiles where id = p_user and role = 'b') then raise exception 'user_not_found' using errcode = 'P0002'; end if;
  if p_on then insert into support_private.fs_listeners(user_id) values (p_user) on conflict do nothing;
  else delete from support_private.fs_listeners where user_id = p_user; end if;
  perform admin_core.write_audit(actor, 'fs_listener.set', 'profile', p_user::text, p_reason, null, jsonb_build_object('selected', p_on), 'rpc');
end $$;
revoke all on function public.admin_fs_overview(), public.admin_fs_set_listener(uuid, boolean, text),
  public.admin_fs_save_session(uuid, text, int, int, int, text, boolean, text) from public, anon;
grant execute on function public.admin_fs_overview(), public.admin_fs_set_listener(uuid, boolean, text),
  public.admin_fs_save_session(uuid, text, int, int, int, text, boolean, text) to authenticated;

-- Listener: is this Listener selected for Full Friendly Session? (home shows a small info card, no on/off switch)
create or replace function public.fs_am_selected() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from support_private.fs_listeners where user_id = auth.uid());
$$;
revoke all on function public.fs_am_selected() from public, anon;
grant execute on function public.fs_am_selected() to authenticated;
