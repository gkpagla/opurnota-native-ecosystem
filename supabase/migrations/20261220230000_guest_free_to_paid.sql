-- Keep the active offer, but allow a funded Guest to continue at the regular rate
-- after the daily free allowance is exhausted. Settled usage counts only free time.
create or replace function support_private.guest_free_offer_deadline(p_guest uuid,p_offer uuid,p_started timestamptz)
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
    least(day_end,d.closed_at,d.media_at+make_interval(secs=>coalesce(d.free_offer_seconds,0)))
      - greatest(day_start,d.media_at)
  )))),0) into used_seconds
  from public.cash_dispatches d
  where d.caller_id=p_guest and d.free_offer_id is not null and d.media_at is not null
    and d.closed_at > day_start and d.media_at < day_end;

  return least(day_end,p_started+make_interval(secs=>greatest(0,minutes_limit*60-ceil(used_seconds))));
end;
$$;

create or replace function support_private.check_guest_free_offer_limit()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if support_private.guest_free_offer_deadline(new.caller_id,new.free_offer_id,clock_timestamp()) <= clock_timestamp()
    and coalesce((select balance_paisa from public.cash_wallets where user_id=new.caller_id),0) < new.customer_paisa then
    raise exception 'Insufficient cash balance';
  end if;
  return new;
end;
$$;

create or replace function public.guest_active_free_offer() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id',o.id,'mode',o.mode,'ends_at',o.ends_at,'server_now',now(),
    'daily_minutes_limit',o.daily_minutes_limit,
    'popup',(select to_jsonb(p)-'audience' from support_private.app_popups p where p.audience='a')
  )
  from support_private.guest_free_offers o
  where exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='a')
    and o.stopped_at is null and o.starts_at<=now() and o.ends_at>now()
    and coalesce(support_private.guest_free_offer_deadline(auth.uid(),o.id,now())>now(),true)
  order by o.starts_at desc limit 1;
$$;

create or replace function public.cash_confirm_call(p_call uuid)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare
  d public.cash_dispatches%rowtype;
  actor uuid:=auth.uid();
  started timestamptz;
  free_left int;
  balance bigint;
  offer_deadline timestamptz;
begin
  select * into d from public.cash_dispatches where call_id=p_call for update;
  if not found or actor is null or actor not in (d.caller_id,d.listener_id) then
    raise exception 'Call access required' using errcode='42501';
  end if;
  if d.state='closed' then return d.closed_at; end if;
  if support_private.is_blocked(d.caller_id) or support_private.is_blocked(d.listener_id) or
    least(coalesce(d.stop_at,d.accepted_at+interval '45 seconds'),
      coalesce(case when d.media_at is not null then least(d.caller_seen_at,d.listener_seen_at)+interval '15 seconds' end,'infinity'))<=clock_timestamp() then
    perform support_private.cash_close(d.id,least(clock_timestamp(),
      least(d.caller_seen_at,d.listener_seen_at)+interval '3 seconds'));
    return clock_timestamp();
  end if;
  update public.cash_dispatches set caller_ready=caller_ready or actor=caller_id,
    listener_ready=listener_ready or actor=listener_id,
    caller_seen_at=case when actor=caller_id then clock_timestamp() else caller_seen_at end,
    listener_seen_at=case when actor=listener_id then clock_timestamp() else listener_seen_at end
    where id=d.id returning * into d;
  if d.media_at is not null then return d.stop_at; end if;
  if not (d.caller_ready and d.listener_ready) then return null; end if;
  started:=clock_timestamp();
  if d.free_offer_id is not null then
    offer_deadline := support_private.guest_free_offer_deadline(d.caller_id,d.free_offer_id,started);
    free_left := case when offer_deadline is null then 2147483647
      else greatest(0,ceil(extract(epoch from offer_deadline-started))::int) end;
    select balance_paisa into balance from public.cash_wallets where user_id=d.caller_id;
    if free_left=0 and coalesce(balance,0)<d.customer_paisa then
      perform support_private.cash_close(d.id,started);
      return started;
    end if;
    update public.cash_dispatches set media_at=started, free_seconds=free_left,
      free_offer_seconds=0,
      stop_at=case when offer_deadline is null then started+interval '100 years'
        else started+make_interval(secs=>free_left+(coalesce(balance,0)/d.customer_paisa)::double precision*60) end
      where id=d.id returning stop_at into d.stop_at;
    return d.stop_at;
  end if;
  insert into public.daily_free_usage(user_id,usage_date,used_seconds)
    values(d.caller_id,(started at time zone 'Asia/Dhaka')::date,0) on conflict do nothing;
  select greatest(0,60-used_seconds) into strict free_left from public.daily_free_usage
    where user_id=d.caller_id and usage_date=(started at time zone 'Asia/Dhaka')::date for update;
  select balance_paisa into balance from public.cash_wallets where user_id=d.caller_id;
  update public.cash_dispatches set media_at=started,free_seconds=free_left,
    stop_at=started+make_interval(secs=>free_left+(coalesce(balance,0)/d.customer_paisa)::double precision*60)
    where id=d.id returning stop_at into d.stop_at;
  return d.stop_at;
end;
$$;

create or replace function support_private.cash_close(p_id uuid,p_when timestamptz)
returns void language plpgsql set search_path = '' as $$
declare
  d public.cash_dispatches%rowtype;
  elapsed int:=0;
  paid int:=0;
  free_used int:=0;
  charge bigint:=0;
  earning bigint:=0;
  available bigint;
begin
  select * into strict d from public.cash_dispatches where id=p_id for update;
  if d.state='closed' then return; end if;
  if d.media_at is not null then
    elapsed:=greatest(0,floor(extract(epoch from least(p_when,d.stop_at)-d.media_at))::int);
    if d.free_offer_id is not null then
      -- A NULL marker identifies calls already connected before this migration.
      free_used:=case when d.free_offer_seconds is null then elapsed else least(elapsed,d.free_seconds) end;
      paid:=elapsed-free_used;
      select balance_paisa into available from public.cash_wallets where user_id=d.caller_id for update;
      paid:=least(paid::bigint,(coalesce(available,0)/d.customer_paisa)*60)::int;
      charge:=((paid+59)/60)::bigint*d.customer_paisa;
      earning:=((free_used::bigint+paid)*d.listener_paisa+30)/60;
    else
      free_used:=least(elapsed,d.free_seconds);
      paid:=elapsed-free_used;
      if free_used > 0 then
        update public.daily_free_usage set used_seconds=60,updated_at=p_when
          where user_id=d.caller_id and usage_date=(d.media_at at time zone 'Asia/Dhaka')::date;
      end if;
      select balance_paisa into available from public.cash_wallets where user_id=d.caller_id for update;
      paid:=least(paid::bigint,(coalesce(available,0)/d.customer_paisa)*60)::int;
      charge:=((paid+59)/60)::bigint*d.customer_paisa;
      earning:=((free_used::bigint+paid)*d.listener_paisa+30)/60;
    end if;
    perform support_private.cash_post(d.caller_id,'charge',-charge,d.id,'কল চার্জ');
    perform support_private.cash_post(d.listener_id,'earning',earning,d.id,'কল থেকে আয়');
    perform support_private.cash_post(null,'platform',charge-earning,d.id,'প্ল্যাটফর্মের অংশ');
  end if;
  if d.call_id is not null then
    update public.calls set ended_at=least(p_when,coalesce(d.stop_at,p_when)),duration_minutes=(elapsed+59)/60
      where id=d.call_id and ended_at is null;
    update public.presence set is_busy=false where user_id=d.listener_id;
  end if;
  update public.cash_offers set state='closed' where dispatch_id=p_id and state='ringing';
  update public.cash_dispatches set state='closed',paid_seconds=paid,closed_at=p_when,
    free_offer_seconds=case when d.free_offer_id is not null then free_used end where id=p_id;
end;
$$;
