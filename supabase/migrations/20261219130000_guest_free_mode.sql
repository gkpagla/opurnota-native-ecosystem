-- Offer identity is held on the dispatch, independent of later changes to the offer.
create table support_private.guest_free_offers (
  id uuid primary key default gen_random_uuid(),
  mode text not null check (mode in ('audio','video','both')),
  starts_at timestamptz not null default clock_timestamp(),
  ends_at timestamptz not null,
  stopped_at timestamptz,
  actor_id uuid not null
);
alter table support_private.guest_free_offers enable row level security;
revoke all on support_private.guest_free_offers from public, anon, authenticated;
alter table public.cash_dispatches add column free_offer_id uuid references support_private.guest_free_offers(id),
  add column free_offer_seconds integer;
create index cash_dispatches_free_offer on public.cash_dispatches(free_offer_id,closed_at desc,id)
  where free_offer_id is not null;

create function public.admin_set_guest_free_mode(p_mode text, p_ends_at timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform admin_core.require('rates.manage');
  if p_mode is not null and (p_mode not in ('audio','video','both') or p_ends_at is null or p_ends_at <= clock_timestamp()) then
    raise exception 'Invalid offer';
  end if;
  perform pg_advisory_xact_lock(1261077);
  update support_private.guest_free_offers set stopped_at=clock_timestamp()
    where stopped_at is null and ends_at > clock_timestamp();
  if p_mode is not null then
    insert into support_private.guest_free_offers(mode,ends_at,actor_id) values (p_mode,p_ends_at,auth.uid());
  end if;
end;
$$;

create function public.admin_guest_free_mode(p_offer uuid, p_offset integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare selected uuid; result jsonb;
begin
  perform admin_core.require('finance.read');
  select id into selected from support_private.guest_free_offers order by starts_at desc limit 1;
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
      where o.stopped_at is null and o.ends_at>now() order by o.starts_at desc limit 1),
    'offers',coalesce((select jsonb_agg(to_jsonb(o)-'actor_id' order by starts_at desc) from support_private.guest_free_offers o),'[]'::jsonb),
    'rows',coalesce((select jsonb_agg(to_jsonb(page) order by closed_at desc,id) from page),'[]'::jsonb),
    'guests',(select count(distinct caller_id) from activity where media_at is not null),
    'connected',(select count(*) from activity where media_at is not null),
    'seconds',(select coalesce(sum(free_offer_seconds),0) from activity),
    'cost',(select coalesce(sum(earning),0) from activity)
  ) into result;
  return result;
end;
$$;
revoke all on function public.admin_set_guest_free_mode(text,timestamptz), public.admin_guest_free_mode(uuid,integer) from public, anon;
grant execute on function public.admin_set_guest_free_mode(text,timestamptz), public.admin_guest_free_mode(uuid,integer) to authenticated;

CREATE OR REPLACE FUNCTION public.cash_confirm_call(p_call uuid)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE d public.cash_dispatches%ROWTYPE; actor uuid:=auth.uid(); started timestamptz; free_left int; balance bigint;
BEGIN
  SELECT * INTO d FROM public.cash_dispatches WHERE call_id=p_call FOR UPDATE;
  IF NOT FOUND OR actor IS NULL OR actor NOT IN (d.caller_id,d.listener_id) THEN RAISE EXCEPTION 'Call access required' USING ERRCODE='42501'; END IF;
  IF d.state='closed' THEN RETURN d.closed_at; END IF;
  IF support_private.is_blocked(d.caller_id) OR support_private.is_blocked(d.listener_id) OR
    least(coalesce(d.stop_at,d.accepted_at+interval '45 seconds'),
      coalesce(CASE WHEN d.media_at IS NOT NULL THEN least(d.caller_seen_at,d.listener_seen_at)+interval '15 seconds' END,'infinity'))<=clock_timestamp() THEN
    PERFORM support_private.cash_close(d.id,least(clock_timestamp(),
      least(d.caller_seen_at,d.listener_seen_at)+interval '3 seconds'));
    RETURN clock_timestamp();
  END IF;
  UPDATE public.cash_dispatches SET caller_ready=caller_ready OR actor=caller_id,
    listener_ready=listener_ready OR actor=listener_id,
    caller_seen_at=CASE WHEN actor=caller_id THEN clock_timestamp() ELSE caller_seen_at END,
    listener_seen_at=CASE WHEN actor=listener_id THEN clock_timestamp() ELSE listener_seen_at END
    WHERE id=d.id RETURNING * INTO d;
  IF d.media_at IS NOT NULL THEN RETURN d.stop_at; END IF;
  IF NOT (d.caller_ready AND d.listener_ready) THEN RETURN NULL; END IF;
  started:=clock_timestamp();
  IF d.free_offer_id IS NOT NULL THEN
    UPDATE public.cash_dispatches SET media_at=started, free_seconds=0, stop_at=started+interval '100 years'
      WHERE id=d.id RETURNING stop_at INTO d.stop_at;
    RETURN d.stop_at;
  END IF;
  INSERT INTO public.daily_free_usage(user_id,usage_date,used_seconds)
    VALUES(d.caller_id,(started AT TIME ZONE 'Asia/Dhaka')::date,0) ON CONFLICT DO NOTHING;
  SELECT greatest(0,60-used_seconds) INTO STRICT free_left FROM public.daily_free_usage
    WHERE user_id=d.caller_id AND usage_date=(started AT TIME ZONE 'Asia/Dhaka')::date FOR UPDATE;
  SELECT balance_paisa INTO balance FROM public.cash_wallets WHERE user_id=d.caller_id;
  UPDATE public.cash_dispatches SET media_at=started,free_seconds=free_left,
    stop_at=started+make_interval(secs=>free_left+(coalesce(balance,0)/d.customer_paisa)::double precision*60)
  WHERE id=d.id RETURNING stop_at INTO d.stop_at;
  RETURN d.stop_at;
END;
$function$;

CREATE OR REPLACE FUNCTION support_private.cash_close(p_id uuid, p_when timestamp with time zone)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  d public.cash_dispatches%ROWTYPE;
  elapsed int:=0;
  paid int:=0;
  free_used int:=0;
  charge bigint:=0;
  earning bigint:=0;
  available bigint;
BEGIN
  SELECT * INTO STRICT d FROM public.cash_dispatches WHERE id=p_id FOR UPDATE;
  IF d.state='closed' THEN RETURN; END IF;
  IF d.media_at IS NOT NULL THEN
    elapsed:=greatest(0,floor(extract(epoch FROM least(p_when,d.stop_at)-d.media_at))::int);
    IF d.free_offer_id IS NOT NULL THEN
      earning:=(elapsed::bigint*d.listener_paisa+30)/60;
    ELSE
    free_used:=least(elapsed,d.free_seconds);
    paid:=elapsed-free_used;
    IF free_used > 0 THEN
      UPDATE public.daily_free_usage SET used_seconds=60,updated_at=p_when
        WHERE user_id=d.caller_id AND usage_date=(d.media_at AT TIME ZONE 'Asia/Dhaka')::date;
    END IF;
    SELECT balance_paisa INTO available FROM public.cash_wallets WHERE user_id=d.caller_id FOR UPDATE;
    paid:=least(paid::bigint,(coalesce(available,0)/d.customer_paisa)*60)::int;
    charge:=((paid+59)/60)::bigint*d.customer_paisa;
    -- Pay for free time from the platform share. Round once per call.
    earning:=((free_used::bigint+paid)*d.listener_paisa+30)/60;
    END IF;
    PERFORM support_private.cash_post(d.caller_id,'charge',-charge,d.id,'কল চার্জ');
    PERFORM support_private.cash_post(d.listener_id,'earning',earning,d.id,'কল থেকে আয়');
    PERFORM support_private.cash_post(NULL,'platform',charge-earning,d.id,'প্ল্যাটফর্মের অংশ');
  END IF;
  IF d.call_id IS NOT NULL THEN
    UPDATE public.calls SET ended_at=least(p_when,coalesce(d.stop_at,p_when)),duration_minutes=(elapsed+59)/60
      WHERE id=d.call_id AND ended_at IS NULL;
    UPDATE public.presence SET is_busy=false WHERE user_id=d.listener_id;
  END IF;
  UPDATE public.cash_offers SET state='closed' WHERE dispatch_id=p_id AND state='ringing';
  UPDATE public.cash_dispatches SET state='closed',paid_seconds=paid,closed_at=p_when,
    free_offer_seconds=CASE WHEN d.free_offer_id IS NOT NULL THEN elapsed END WHERE id=p_id;
END;
$function$;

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
    WHERE stopped_at IS NULL AND ends_at > clock_timestamp() AND mode IN (p_media,'both')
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
    WHERE stopped_at IS NULL AND ends_at > clock_timestamp() AND mode IN (p_media,'both')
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
