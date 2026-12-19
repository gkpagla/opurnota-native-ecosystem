alter table support_private.guest_free_offers add column created_at timestamptz;
update support_private.guest_free_offers set created_at=starts_at;
alter table support_private.guest_free_offers alter column created_at set default clock_timestamp(), alter column created_at set not null;

create function public.admin_schedule_guest_free_mode(p_mode text, p_starts_at timestamptz, p_ends_at timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform admin_core.require('rates.manage');
  if p_mode is not null and (p_mode not in ('audio','video','both') or p_starts_at is null or p_ends_at is null or p_ends_at <= greatest(p_starts_at, clock_timestamp())) then
    raise exception 'Invalid offer';
  end if;
  perform pg_advisory_xact_lock(1261077);
  update support_private.guest_free_offers set stopped_at=clock_timestamp()
    where stopped_at is null and ends_at > clock_timestamp();
  if p_mode is not null then
    insert into support_private.guest_free_offers(mode,starts_at,ends_at,actor_id) values (p_mode,p_starts_at,p_ends_at,auth.uid());
  end if;
end;
$$;

create or replace function public.admin_guest_free_mode(p_offer uuid, p_offset integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare selected uuid; result jsonb;
begin
  perform admin_core.require('finance.read');
  select id into selected from support_private.guest_free_offers order by created_at desc,id desc limit 1;
  selected := coalesce(p_offer,selected);
  with activity as (
    select d.id,d.media,d.caller_id,d.closed_at,d.media_at,d.free_offer_seconds,
      g.nickname as guest_name,l.nickname as listener_name,coalesce(e.paisa,0) as earning
    from public.cash_dispatches d left join public.profiles g on g.id=d.caller_id
    left join public.profiles l on l.id=d.listener_id
    left join lateral (select sum(paisa) as paisa from public.cash_ledger
      where source=d.id and kind='earning' and user_id=d.listener_id) e on true
    where d.free_offer_id=selected and d.state='closed'
  ), page as (
    select * from activity order by closed_at desc,id limit 26 offset greatest(p_offset,0)
  )
  select jsonb_build_object(
    'selected',selected,
    'active',(select to_jsonb(o)-'actor_id' from support_private.guest_free_offers o
      where o.stopped_at is null and o.starts_at<=now() and o.ends_at>now() order by o.starts_at desc limit 1),
    'scheduled',(select to_jsonb(o)-'actor_id' from support_private.guest_free_offers o
      where o.stopped_at is null and o.starts_at>now() order by o.starts_at limit 1),
    'offers',coalesce((select jsonb_agg(to_jsonb(o)-'actor_id' order by created_at desc,id desc) from support_private.guest_free_offers o),'[]'::jsonb),
    'rows',coalesce((select jsonb_agg(to_jsonb(page) order by closed_at desc,id) from page),'[]'::jsonb),
    'guests',(select count(distinct caller_id) from activity where media_at is not null),
    'connected',(select count(*) from activity where media_at is not null),
    'seconds',(select coalesce(sum(free_offer_seconds),0) from activity),
    'cost',(select coalesce(sum(earning),0) from activity)
  ) into result;
  return result;
end;
$$;

CREATE OR REPLACE FUNCTION public.cash_start_call(p_media text, p_expected_paisa integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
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
      AND NOT growth.on_break(p.id);
  IF NOT FOUND THEN RAISE EXCEPTION 'No listener available'; END IF;
  RETURN d.id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.native_start_direct_call(p_media text, p_expected_paisa integer, p_listener uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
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
      AND NOT growth.on_break(p.id);
  IF NOT FOUND THEN RAISE EXCEPTION 'No listener available'; END IF;
  RETURN d.id;
END;
$function$;

revoke all on function public.admin_schedule_guest_free_mode(text,timestamptz,timestamptz) from public, anon;
grant execute on function public.admin_schedule_guest_free_mode(text,timestamptz,timestamptz) to authenticated;
