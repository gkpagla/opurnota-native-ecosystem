-- 94: per-Listener admin switches: "random sessions" and "direct sessions". Chat, wallet, withdrawal, admin calls, running calls and booked sessions are untouched.
begin;

create table if not exists support_private.listener_call_blocks (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  no_random boolean not null default false,
  no_direct boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table support_private.listener_call_blocks enable row level security;

create or replace function support_private.lcb_off(p_user uuid, p_kind text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select case p_kind when 'random' then b.no_random else b.no_direct end
    from support_private.listener_call_blocks b where b.user_id = p_user), false);
$$;

create or replace function public.admin_listener_call_status(p_user uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare actor uuid := admin_core.require('users.manage'); b support_private.listener_call_blocks%rowtype;
begin
  select * into b from support_private.listener_call_blocks where user_id = p_user;
  return jsonb_build_object('random_on', not coalesce(b.no_random, false), 'direct_on', not coalesce(b.no_direct, false));
end $$;

create or replace function public.admin_listener_call_set(p_user uuid, p_random_on boolean, p_direct_on boolean, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare actor uuid := admin_core.require('users.manage');
begin
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required'; end if;
  if not exists (select 1 from public.profiles where id = p_user and role = 'b') then raise exception 'user_not_found' using errcode = 'P0002'; end if;
  insert into support_private.listener_call_blocks(user_id, no_random, no_direct, updated_at, updated_by)
    values (p_user, not p_random_on, not p_direct_on, now(), actor)
    on conflict (user_id) do update set no_random = excluded.no_random, no_direct = excluded.no_direct, updated_at = now(), updated_by = actor;
  perform admin_core.write_audit(actor, 'listener_call.set', 'profile', p_user::text, p_reason, null,
    jsonb_build_object('random_on', p_random_on, 'direct_on', p_direct_on), 'rpc');
end $$;

revoke all on function public.admin_listener_call_status(uuid), public.admin_listener_call_set(uuid, boolean, boolean, text) from public, anon;
grant execute on function public.admin_listener_call_status(uuid), public.admin_listener_call_set(uuid, boolean, boolean, text) to authenticated;

-- Random: cash_start_call
CREATE OR REPLACE FUNCTION public.cash_start_call(p_media text, p_expected_paisa integer)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  actor uuid:=auth.uid();
  d public.cash_dispatches%ROWTYPE;
  rate public.cash_rates%ROWTYPE;
  free_left int;
  balance bigint;
  offer uuid;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=actor AND role='a') OR support_private.is_blocked(actor) THEN
    RAISE EXCEPTION 'Caller access required' USING ERRCODE='42501';
  END IF;
  SELECT * INTO STRICT rate FROM public.cash_rates WHERE media=p_media;
  IF p_expected_paisa IS DISTINCT FROM rate.customer_paisa THEN RAISE EXCEPTION 'Call rate changed'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(actor::text,1));
  PERFORM support_private.cash_reap(actor);
  SELECT * INTO d FROM public.cash_dispatches WHERE caller_id=actor AND state IN ('ringing','connected') FOR UPDATE;
  IF FOUND THEN
    IF (d.state='ringing' AND d.expires_at<=clock_timestamp()) OR (d.state='connected' AND
      coalesce(d.stop_at,d.accepted_at+interval '45 seconds')<=clock_timestamp()) THEN
      PERFORM support_private.cash_close(d.id,clock_timestamp());
    ELSE RAISE EXCEPTION 'A call is already active'; END IF;
  END IF;
  SELECT greatest(0,60-used_seconds) INTO free_left FROM public.daily_free_usage
    WHERE user_id=actor AND usage_date=(now() AT TIME ZONE 'Asia/Dhaka')::date;
  SELECT balance_paisa INTO balance FROM public.cash_wallets WHERE user_id=actor;
  SELECT id INTO offer FROM support_private.guest_free_offers
    WHERE stopped_at IS NULL AND starts_at <= clock_timestamp() AND ends_at > clock_timestamp() AND mode IN (p_media,'both')
    ORDER BY starts_at DESC LIMIT 1;
  IF offer IS NULL AND coalesce(free_left,60)=0 AND coalesce(balance,0)<rate.customer_paisa THEN RAISE EXCEPTION 'Insufficient cash balance'; END IF;
  INSERT INTO public.cash_dispatches(caller_id,media,customer_paisa,listener_paisa,free_offer_id)
    VALUES(actor,p_media,rate.customer_paisa,rate.listener_paisa,offer) RETURNING * INTO d;
  INSERT INTO public.cash_offers(dispatch_id,listener_id,caller_id,media,expires_at)
    SELECT d.id,p.id,actor,p_media,d.expires_at FROM public.presence presence
      JOIN public.profiles p ON p.id=presence.user_id
    WHERE p.role='b' AND presence.is_online AND NOT presence.is_busy
      AND (CASE p_media WHEN 'audio' THEN presence.accepts_audio WHEN 'video' THEN presence.accepts_video ELSE false END) AND NOT EXISTS (SELECT 1 FROM support_private.call_answer_reservations r WHERE r.listener_id=p.id AND r.hold_until>clock_timestamp())
      AND support_private.presence_reachable(presence.user_id,presence.last_seen) AND NOT support_private.is_blocked(p.id) AND NOT safety.is_blocked_pair_media(actor, p.id, p_media)
      AND NOT growth.on_break(p.id)
      AND NOT support_private.lcb_off(p.id,'random');
  IF NOT FOUND THEN RAISE EXCEPTION 'No listener available'; END IF;
  RETURN d.id;
END;
$function$;

-- Direct: native_start_direct_call
CREATE OR REPLACE FUNCTION public.native_start_direct_call(p_media text, p_expected_paisa integer, p_listener uuid)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  actor uuid:=auth.uid();
  d public.cash_dispatches%ROWTYPE;
  rate public.cash_rates%ROWTYPE;
  free_left int;
  balance bigint;
  offer uuid;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=actor AND role='a') OR support_private.is_blocked(actor) THEN
    RAISE EXCEPTION 'Caller access required' USING ERRCODE='42501';
  END IF;
  SELECT * INTO STRICT rate FROM public.cash_rates WHERE media=p_media;
  IF p_expected_paisa IS DISTINCT FROM rate.customer_paisa THEN RAISE EXCEPTION 'Call rate changed'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(actor::text,1));
  PERFORM support_private.cash_reap(actor);
  SELECT * INTO d FROM public.cash_dispatches WHERE caller_id=actor AND state IN ('ringing','connected') FOR UPDATE;
  IF FOUND THEN
    IF (d.state='ringing' AND d.expires_at<=clock_timestamp()) OR (d.state='connected' AND
      coalesce(d.stop_at,d.accepted_at+interval '45 seconds')<=clock_timestamp()) THEN
      PERFORM support_private.cash_close(d.id,clock_timestamp());
    ELSE RAISE EXCEPTION 'A call is already active'; END IF;
  END IF;
  SELECT greatest(0,60-used_seconds) INTO free_left FROM public.daily_free_usage
    WHERE user_id=actor AND usage_date=(now() AT TIME ZONE 'Asia/Dhaka')::date;
  SELECT balance_paisa INTO balance FROM public.cash_wallets WHERE user_id=actor;
  SELECT id INTO offer FROM support_private.guest_free_offers
    WHERE stopped_at IS NULL AND starts_at <= clock_timestamp() AND ends_at > clock_timestamp() AND mode IN (p_media,'both')
    ORDER BY starts_at DESC LIMIT 1;
  IF offer IS NULL AND coalesce(free_left,60)=0 AND coalesce(balance,0)<rate.customer_paisa THEN RAISE EXCEPTION 'Insufficient cash balance'; END IF;
  INSERT INTO public.cash_dispatches(caller_id,media,customer_paisa,listener_paisa,free_offer_id)
    VALUES(actor,p_media,rate.customer_paisa,rate.listener_paisa,offer) RETURNING * INTO d;
  INSERT INTO public.cash_offers(dispatch_id,listener_id,caller_id,media,expires_at)
    SELECT d.id,p.id,actor,p_media,d.expires_at FROM public.presence presence
      JOIN public.profiles p ON p.id=presence.user_id
    WHERE p.id=p_listener AND p.role='b' AND presence.is_online AND NOT presence.is_busy
      AND (CASE p_media WHEN 'audio' THEN presence.accepts_audio WHEN 'video' THEN presence.accepts_video ELSE false END) AND NOT EXISTS (SELECT 1 FROM support_private.call_answer_reservations r WHERE r.listener_id=p.id AND r.hold_until>clock_timestamp())
      AND support_private.presence_reachable(presence.user_id,presence.last_seen) AND NOT support_private.is_blocked(p.id) AND NOT safety.is_blocked_pair_media(actor, p.id, p_media)
      AND NOT growth.on_break(p.id)
      AND NOT support_private.lcb_off(p.id,'direct');
  IF NOT FOUND THEN RAISE EXCEPTION 'No listener available'; END IF;
  RETURN d.id;
END;
$function$;

-- Friendly session, direct list + start
CREATE OR REPLACE FUNCTION public.fs_direct_listeners()
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
declare me uuid := auth.uid();
begin
  if not exists (select 1 from support_private.fs_direct_guests where user_id = me) then raise exception 'Not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'nickname', p.nickname) order by p.nickname)
    from support_private.fs_online_listeners(me) l join public.profiles p on p.id = l
    where not support_private.lcb_off(p.id,'direct')), '[]'::jsonb);
end $function$;

CREATE OR REPLACE FUNCTION public.fs_start_direct(p_session uuid, p_expected_guest_paisa integer, p_listener uuid)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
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
  if support_private.lcb_off(p_listener,'direct') or not exists (select 1 from support_private.fs_online_listeners(actor) l where l = p_listener) then raise exception 'No listener available'; end if;
  select balance_paisa into balance from public.cash_wallets where user_id = actor;
  if coalesce(balance, 0) < s.guest_paisa then raise exception 'Insufficient cash balance'; end if;
  insert into public.cash_dispatches(caller_id, media, customer_paisa, listener_paisa, fs_session_id, fs_name, fs_mode, fs_seconds, fs_guest_paisa, fs_listener_paisa)
    values (actor, 'video', round(s.guest_paisa * 60.0 / s.seconds)::int, round(s.listener_paisa * 60.0 / s.seconds)::int,
      s.id, s.name, s.charge_mode, s.seconds, s.guest_paisa, s.listener_paisa) returning * into d;
  insert into public.cash_offers(dispatch_id, listener_id, caller_id, media, expires_at) values (d.id, p_listener, actor, 'video', d.expires_at);
  return d.id;
end $function$;

-- Friendly session, random
CREATE OR REPLACE FUNCTION public.fs_start_session(p_session uuid, p_expected_guest_paisa integer)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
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
    select d.id, l, actor, 'video', d.expires_at from support_private.fs_online_listeners(actor) l
    where not support_private.lcb_off(l,'random');
  if not found then raise exception 'No listener available'; end if;
  return d.id;
end $function$;

-- Guest list. Random OFF => listed as busy (so the random-call check and busy popup are right; chat still sees them online).
-- Both OFF => also not accepting audio/video (no direct-call option on their card).
CREATE OR REPLACE FUNCTION public.safety_online_listeners_by_media()
 RETURNS TABLE(id uuid, nickname text, avatar_url text, is_busy boolean, accepts_audio boolean, accepts_video boolean)
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
begin
  begin
    if auth.uid() is not null and exists (select 1 from public.profiles pr where pr.id = auth.uid() and pr.role = 'a') then
      insert into chat.guest_seen(user_id, seen_at) values (auth.uid(), now())
        on conflict (user_id) do update set seen_at = now() where chat.guest_seen.seen_at < now() - interval '8 seconds';
    end if;
  exception when others then null;
  end;
  return query
    select l.id, l.nickname, l.avatar_url,
           l.is_busy or support_private.lcb_off(l.id,'random'),
           l.accepts_audio and not safety.is_blocked_pair_media(auth.uid(), l.id, 'audio')
             and not (support_private.lcb_off(l.id,'random') and support_private.lcb_off(l.id,'direct')),
           l.accepts_video and not safety.is_blocked_pair_media(auth.uid(), l.id, 'video')
             and not (support_private.lcb_off(l.id,'random') and support_private.lcb_off(l.id,'direct'))
    from public.online_listeners_by_media() l
    where not safety.is_blocked_pair_full(auth.uid(), l.id);
end $function$;

commit;
