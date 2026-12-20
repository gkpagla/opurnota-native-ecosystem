alter table support_private.guest_free_offers
  add column daily_minutes_limit integer check (daily_minutes_limit between 1 and 1440);

create function public.admin_schedule_guest_free_mode(
  p_mode text, p_starts_at timestamptz, p_ends_at timestamptz, p_daily_minutes_limit integer
)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_schedule_guest_free_mode(p_mode,p_starts_at,p_ends_at);
  if p_mode is not null then
    update support_private.guest_free_offers set daily_minutes_limit=p_daily_minutes_limit
    where stopped_at is null and mode=p_mode and starts_at=p_starts_at and ends_at=p_ends_at;
  end if;
end;
$$;
revoke all on function public.admin_schedule_guest_free_mode(text,timestamptz,timestamptz,integer) from public, anon;
grant execute on function public.admin_schedule_guest_free_mode(text,timestamptz,timestamptz,integer) to authenticated;

create index cash_dispatches_guest_free_usage on public.cash_dispatches(caller_id,closed_at)
  where free_offer_id is not null and media_at is not null;

-- Count settled offer time overlapping the current Dhaka day across offer schedules and media.
create function support_private.guest_free_offer_deadline(p_guest uuid,p_offer uuid,p_started timestamptz)
returns timestamptz language plpgsql stable set search_path = '' as $$
declare
  minutes_limit integer;
  local_day date := (p_started at time zone 'Asia/Dhaka')::date;
  day_start timestamptz := local_day::timestamp at time zone 'Asia/Dhaka';
  day_end timestamptz := (local_day+1)::timestamp at time zone 'Asia/Dhaka';
  used_seconds double precision;
begin
  select daily_minutes_limit into minutes_limit from support_private.guest_free_offers where id=p_offer;
  if minutes_limit is null then return null; end if;

  select coalesce(sum(greatest(0,extract(epoch from (
    least(day_end,d.closed_at,d.stop_at) - greatest(day_start,d.media_at)
  )))),0) into used_seconds
  from public.cash_dispatches d
  where d.caller_id=p_guest and d.free_offer_id is not null and d.media_at is not null
    and d.closed_at > day_start and d.media_at < day_end;

  return least(day_end,p_started+make_interval(secs=>greatest(0,minutes_limit*60-ceil(used_seconds))));
end;
$$;

-- Both dispatch entry points already serialize calls for each caller and settle stale calls.
create function support_private.check_guest_free_offer_limit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  checked_at timestamptz := clock_timestamp();
begin
  if support_private.guest_free_offer_deadline(new.caller_id,new.free_offer_id,checked_at) <= checked_at then
    raise exception 'আজকের ফ্রি কলের সীমা শেষ হয়েছে';
  end if;
  return new;
end;
$$;

revoke all on function support_private.guest_free_offer_deadline(uuid,uuid,timestamptz),
  support_private.check_guest_free_offer_limit() from public, anon, authenticated;

create trigger cash_dispatch_guest_free_offer_limit
before insert on public.cash_dispatches
for each row when (new.free_offer_id is not null)
execute function support_private.check_guest_free_offer_limit();

CREATE OR REPLACE FUNCTION public.cash_confirm_call(p_call uuid)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE d public.cash_dispatches%ROWTYPE; actor uuid:=auth.uid(); started timestamptz; free_left int; balance bigint; offer_deadline timestamptz;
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
    offer_deadline := support_private.guest_free_offer_deadline(d.caller_id,d.free_offer_id,started);
    IF offer_deadline <= started THEN
      PERFORM support_private.cash_close(d.id,started);
      RETURN started;
    END IF;
    UPDATE public.cash_dispatches SET media_at=started, free_seconds=0,
      stop_at=coalesce(offer_deadline,started+interval '100 years')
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
