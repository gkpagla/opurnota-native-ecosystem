-- Full Friendly Session: admin-permitted Guests can pick ONE selected+ON+online Listener and call only them.
-- Additive only (no DROP, existing functions untouched). Guests without the permission keep the random call.
create table if not exists support_private.fs_direct_guests (
  user_id uuid primary key references public.profiles(id),
  added_at timestamptz not null default now()
);
alter table support_private.fs_direct_guests enable row level security;
revoke all on support_private.fs_direct_guests from public, anon, authenticated;

-- Guest app: do I have the permission?
create or replace function public.fs_can_direct() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from support_private.fs_direct_guests where user_id = auth.uid());
$$;

-- Guest app (permitted Guests only): the Listeners that can be called right now.
create or replace function public.fs_direct_listeners() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if not exists (select 1 from support_private.fs_direct_guests where user_id = me) then raise exception 'Not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'nickname', p.nickname) order by p.nickname)
    from support_private.fs_online_listeners(me) l join public.profiles p on p.id = l), '[]'::jsonb);
end $$;

-- Same as fs_start_session, but rings only the chosen Listener. Server checks the permission and that the Listener is callable now.
create or replace function public.fs_start_direct(p_session uuid, p_expected_guest_paisa int, p_listener uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid(); s support_private.fs_sessions%rowtype; d public.cash_dispatches%rowtype; balance bigint;
begin
  if not exists (select 1 from public.profiles where id = actor and role = 'a') or support_private.is_blocked(actor) then
    raise exception 'Caller access required' using errcode = '42501'; end if;
  if not exists (select 1 from support_private.fs_direct_guests where user_id = actor) then raise exception 'Not allowed' using errcode = '42501'; end if;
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
  if not exists (select 1 from support_private.fs_online_listeners(actor) l where l = p_listener) then raise exception 'No listener available'; end if;
  select balance_paisa into balance from public.cash_wallets where user_id = actor;
  if coalesce(balance, 0) < s.guest_paisa then raise exception 'Insufficient cash balance'; end if;
  insert into public.cash_dispatches(caller_id, media, customer_paisa, listener_paisa, fs_session_id, fs_name, fs_mode, fs_seconds, fs_guest_paisa, fs_listener_paisa)
    values (actor, 'video', round(s.guest_paisa * 60.0 / s.seconds)::int, round(s.listener_paisa * 60.0 / s.seconds)::int,
      s.id, s.name, s.charge_mode, s.seconds, s.guest_paisa, s.listener_paisa) returning * into d;
  insert into public.cash_offers(dispatch_id, listener_id, caller_id, media, expires_at) values (d.id, p_listener, actor, 'video', d.expires_at);
  return d.id;
end $$;
revoke all on function public.fs_can_direct(), public.fs_direct_listeners(), public.fs_start_direct(uuid, int, uuid) from public, anon;
grant execute on function public.fs_can_direct(), public.fs_direct_listeners(), public.fs_start_direct(uuid, int, uuid) to authenticated;

-- Admin: read / change the permission for one Guest.
create or replace function public.admin_fs_direct_status(p_user uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare actor uuid := admin_core.require('rates.read');
begin
  return exists (select 1 from support_private.fs_direct_guests where user_id = p_user);
end $$;

create or replace function public.admin_fs_set_direct(p_user uuid, p_on boolean, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := admin_core.require('rates.manage');
begin
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required'; end if;
  if not exists (select 1 from public.profiles where id = p_user and role = 'a') then raise exception 'user_not_found' using errcode = 'P0002'; end if;
  if p_on then insert into support_private.fs_direct_guests(user_id) values (p_user) on conflict do nothing;
  else delete from support_private.fs_direct_guests where user_id = p_user; end if;
  perform admin_core.write_audit(actor, 'fs_direct.set', 'profile', p_user::text, p_reason, null, jsonb_build_object('allowed', p_on), 'rpc');
end $$;
revoke all on function public.admin_fs_direct_status(uuid), public.admin_fs_set_direct(uuid, boolean, text) from public, anon;
grant execute on function public.admin_fs_direct_status(uuid), public.admin_fs_set_direct(uuid, boolean, text) to authenticated;

-- Admin page (Full Friendly Session menu): list of allowed Guests, and a Guest search to add one.
create or replace function public.admin_fs_direct_list() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare actor uuid := admin_core.require('rates.read');
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'nickname', p.nickname, 'phone', p.phone, 'added_at', f.added_at) order by f.added_at desc)
    from support_private.fs_direct_guests f join public.profiles p on p.id = f.user_id), '[]'::jsonb);
end $$;

create or replace function public.admin_fs_search_guests(p_q text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare actor uuid := admin_core.require('rates.read'); q text := btrim(coalesce(p_q, ''));
begin
  if char_length(q) < 2 then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'nickname', x.nickname, 'phone', x.phone, 'allowed', x.allowed))
    from (select p.id, p.nickname, p.phone, exists (select 1 from support_private.fs_direct_guests f where f.user_id = p.id) allowed
      from public.profiles p where p.role = 'a' and p.phone not like 'deleted:%'
        and (p.nickname ilike '%' || q || '%' or p.phone like '%' || q || '%') order by p.nickname limit 20) x), '[]'::jsonb);
end $$;
revoke all on function public.admin_fs_direct_list(), public.admin_fs_search_guests(text) from public, anon;
grant execute on function public.admin_fs_direct_list(), public.admin_fs_search_guests(text) to authenticated;
