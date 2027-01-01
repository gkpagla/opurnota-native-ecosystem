begin;
alter table support_private.fs_sessions add column list_open boolean not null default false, add column deleted_at timestamptz,
  add column listener_consent_text text not null default '' check (char_length(listener_consent_text)<=4000),
  add column guest_info text not null default '' check (char_length(guest_info)<=4000);
alter table support_private.fs_log add column session_id uuid references support_private.fs_sessions(id), add column consent_text text;

create function support_private.fs_effective_consent(p_text text) returns text
language sql stable set search_path='' as $$
  select coalesce(nullif(btrim(p_text),''), (public.fs_terms()->>'listener'),
    E'১. এটি ভিডিও সেশন প্যাকেজ।\n২. গেস্টের সঙ্গে আন্তরিক ও সম্মানজনক আচরণ করুন।\n৩. নিয়ম বুঝে সম্মতি দিন। প্রয়োজনে সাপোর্টে যোগাযোগ করুন।\n৪. গেস্ট রিপোর্ট করলে যাচাইয়ের পর আপনার আয় ফেরত নেওয়া হতে পারে।');
$$;
revoke all on function support_private.fs_effective_consent(text) from public,anon,authenticated;
create table support_private.fs_package_listeners (
  session_id uuid not null references support_private.fs_sessions(id),
  user_id uuid not null references public.profiles(id) on delete cascade,
  enabled boolean not null default false,
  agreed_at timestamptz,
  primary key(session_id,user_id)
);
alter table support_private.fs_package_listeners enable row level security;
revoke all on support_private.fs_package_listeners from public,anon,authenticated;
create index fs_package_listeners_user on support_private.fs_package_listeners(user_id);

CREATE OR REPLACE FUNCTION support_private.fs_online_listeners(p_guest uuid, p_session uuid)
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select p.id from support_private.fs_package_listeners f
    join public.profiles p on p.id = f.user_id and p.role = 'b'
    join public.presence s on s.user_id = p.id
  where f.session_id=p_session and f.enabled and s.is_online and not s.is_busy
    and not exists (select 1 from support_private.call_answer_reservations r where r.listener_id = p.id and r.hold_until > clock_timestamp())
    and support_private.presence_reachable(p.id, s.last_seen)
    and not support_private.is_blocked(p.id)
    and (p_guest is null or not safety.is_blocked_pair_media(p_guest, p.id, 'video'))
    and not growth.on_break(p.id);
$function$;

CREATE OR REPLACE FUNCTION support_private.fs_online_listeners(p_guest uuid)
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
select distinct l from support_private.fs_sessions s cross join lateral support_private.fs_online_listeners(p_guest,s.id) l where s.active and s.deleted_at is null;
$function$;

CREATE OR REPLACE FUNCTION public.fs_am_selected()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
select exists (select 1 from public.profiles where id=auth.uid() and role='b' and phone not like 'deleted:%');
$function$;

CREATE OR REPLACE FUNCTION public.fs_my_state()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
select jsonb_build_object('selected',public.fs_am_selected(),'enabled',exists(select 1 from support_private.fs_package_listeners f join support_private.fs_sessions s on s.id=f.session_id where f.user_id=auth.uid() and f.enabled and s.active and s.deleted_at is null));
$function$;

CREATE OR REPLACE FUNCTION public.fs_sessions_listener()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
select case when public.fs_am_selected() then coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'seconds',s.seconds,'listener_paisa',s.listener_paisa,'enabled',coalesce(f.enabled,false),'consent_text',support_private.fs_effective_consent(s.listener_consent_text)) order by s.guest_paisa desc,s.seconds desc) from support_private.fs_sessions s left join support_private.fs_package_listeners f on f.session_id=s.id and f.user_id=auth.uid() where s.active and s.deleted_at is null),'[]'::jsonb) else '[]'::jsonb end;
$function$;

CREATE OR REPLACE FUNCTION public.fs_sessions_public()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare me uuid := auth.uid();
begin
  if not exists(select 1 from public.profiles where id=me and role='a') then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'seconds',s.seconds,'guest_paisa',s.guest_paisa,'charge_mode',s.charge_mode,
    'can_select', s.list_open or public.fs_can_direct(), 'guest_info', s.guest_info,
    'online',(select count(*) from support_private.fs_online_listeners(me,s.id) l
      where not support_private.lcb_off(l,'random') or ((s.list_open or public.fs_can_direct()) and not support_private.lcb_off(l,'direct'))))
    order by s.guest_paisa,s.seconds) from support_private.fs_sessions s where s.active and s.deleted_at is null),'[]'::jsonb);
end;
$function$;

CREATE OR REPLACE FUNCTION public.fs_set_enabled(p_on boolean)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare me uuid := auth.uid();
begin
  if not public.fs_am_selected() or support_private.is_blocked(me) then raise exception 'Listener access required' using errcode='42501'; end if;
  if p_on is null then raise exception 'Invalid toggle'; end if;
  if p_on then
    -- Legacy app sends true after accepting the shared terms. Custom text requires the new app.
    insert into support_private.fs_package_listeners as f(session_id,user_id,enabled,agreed_at)
      select id,me,true,now() from support_private.fs_sessions
      where active and deleted_at is null and btrim(listener_consent_text)=''
      for share
      on conflict(session_id,user_id) do update set enabled=true,agreed_at=excluded.agreed_at;
    insert into support_private.fs_log(user_id,action,agreement,session_id,consent_text)
      select me,'on','v1',s.id,support_private.fs_effective_consent('') from support_private.fs_sessions s
      where s.active and s.deleted_at is null and btrim(s.listener_consent_text)='';
    return (public.fs_my_state()->>'enabled')::boolean;
  end if;
  update support_private.fs_package_listeners set enabled=false where user_id=me and enabled;
  insert into support_private.fs_log(user_id,action) values(me,'off');
  return false;
end;
$function$;

CREATE OR REPLACE FUNCTION public.fs_set_package_enabled(p_session uuid,p_on boolean,p_accepted_text text default null)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
declare me uuid := auth.uid(); consent text;
begin
  if not public.fs_am_selected() or support_private.is_blocked(me) then raise exception 'Listener access required' using errcode='42501'; end if;
  if p_on is null then raise exception 'Invalid toggle'; end if;
  select support_private.fs_effective_consent(listener_consent_text) into consent from support_private.fs_sessions where id=p_session and active and deleted_at is null for share;
  if not found then raise exception 'Session unavailable'; end if;
  if p_on and p_accepted_text is distinct from consent then raise exception 'consent_required' using errcode='22023'; end if;
  insert into support_private.fs_package_listeners as f(session_id,user_id,enabled,agreed_at)
    values(p_session,me,p_on,case when p_on then now() end)
    on conflict(session_id,user_id) do update set enabled=excluded.enabled,agreed_at=coalesce(excluded.agreed_at,f.agreed_at);
  insert into support_private.fs_log(user_id,action,agreement,session_id,consent_text) values(me,case when p_on then 'on' else 'off' end,case when p_on then 'v1' end,p_session,case when p_on then consent end);
  return p_on;
end;
$$;

CREATE OR REPLACE FUNCTION public.fs_package_direct_listeners(p_session uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
declare me uuid := auth.uid();
begin
  if not exists(select 1 from public.profiles where id=me and role='a') or support_private.is_blocked(me) or not exists(
    select 1 from support_private.fs_sessions s where s.id=p_session and s.active and s.deleted_at is null and (s.list_open or public.fs_can_direct())
  ) then raise exception 'Not allowed' using errcode='42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'nickname',p.nickname) order by p.nickname,p.id)
    from support_private.fs_online_listeners(me,p_session) l join public.profiles p on p.id=l
    where not support_private.lcb_off(p.id,'direct')),'[]'::jsonb);
end;
$$;

CREATE OR REPLACE FUNCTION public.fs_direct_listeners()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare me uuid := auth.uid();
begin
  if not exists (select 1 from support_private.fs_direct_guests where user_id = me) then raise exception 'Not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'nickname', p.nickname) order by p.nickname)
    from support_private.fs_online_listeners(me) l join public.profiles p on p.id = l
    where not support_private.lcb_off(p.id,'direct')), '[]'::jsonb);
end $function$;

CREATE OR REPLACE FUNCTION public.fs_start_session(p_session uuid, p_expected_guest_paisa integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid := auth.uid(); s support_private.fs_sessions%rowtype; d public.cash_dispatches%rowtype; balance bigint;
begin
  if not exists (select 1 from public.profiles where id = actor and role = 'a') or support_private.is_blocked(actor) then
    raise exception 'Caller access required' using errcode = '42501'; end if;
  select * into s from support_private.fs_sessions where id = p_session and active and deleted_at is null for share;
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
    select d.id, l, actor, 'video', d.expires_at from support_private.fs_online_listeners(actor,s.id) l
    where not support_private.lcb_off(l,'random');
  if not found then raise exception 'No listener available'; end if;
  return d.id;
end $function$;

CREATE OR REPLACE FUNCTION public.fs_start_direct(p_session uuid, p_expected_guest_paisa integer, p_listener uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid := auth.uid(); s support_private.fs_sessions%rowtype; d public.cash_dispatches%rowtype; balance bigint;
begin
  if not exists (select 1 from public.profiles where id = actor and role = 'a') or support_private.is_blocked(actor) then
    raise exception 'Caller access required' using errcode = '42501'; end if;
  select * into s from support_private.fs_sessions where id = p_session and active and deleted_at is null for share;
  if not found then raise exception 'Session unavailable'; end if;
  if not (s.list_open or public.fs_can_direct()) then raise exception 'Not allowed' using errcode = '42501'; end if;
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
  if support_private.lcb_off(p_listener,'direct') or not exists (select 1 from support_private.fs_online_listeners(actor,s.id) l where l = p_listener) then raise exception 'No listener available'; end if;
  select balance_paisa into balance from public.cash_wallets where user_id = actor;
  if coalesce(balance, 0) < s.guest_paisa then raise exception 'Insufficient cash balance'; end if;
  insert into public.cash_dispatches(caller_id, media, customer_paisa, listener_paisa, fs_session_id, fs_name, fs_mode, fs_seconds, fs_guest_paisa, fs_listener_paisa)
    values (actor, 'video', round(s.guest_paisa * 60.0 / s.seconds)::int, round(s.listener_paisa * 60.0 / s.seconds)::int,
      s.id, s.name, s.charge_mode, s.seconds, s.guest_paisa, s.listener_paisa) returning * into d;
  insert into public.cash_offers(dispatch_id, listener_id, caller_id, media, expires_at) values (d.id, p_listener, actor, 'video', d.expires_at);
  return d.id;
end $function$;

CREATE OR REPLACE FUNCTION public.cash_answer_call(p_dispatch uuid, p_accept boolean)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE actor uuid:=auth.uid(); d public.cash_dispatches%ROWTYPE; accepted_call uuid;
BEGIN
  IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=actor AND role='b') THEN
    RAISE EXCEPTION 'Listener access required' USING ERRCODE='42501';
  END IF;
  SELECT * INTO d FROM public.cash_dispatches WHERE id=p_dispatch FOR UPDATE;
  IF NOT FOUND OR d.state<>'ringing' OR d.expires_at<=clock_timestamp() THEN RETURN NULL; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.cash_offers WHERE dispatch_id=d.id AND listener_id=actor AND state='ringing') THEN RETURN NULL; END IF;
  IF p_accept IS DISTINCT FROM true THEN
    UPDATE public.cash_offers SET state='closed' WHERE dispatch_id=d.id AND listener_id=actor;
    IF NOT EXISTS(SELECT 1 FROM public.cash_offers WHERE dispatch_id=d.id AND state='ringing') THEN
      PERFORM support_private.cash_close(d.id,clock_timestamp());
    END IF;
    RETURN NULL;
  END IF;
  IF support_private.is_blocked(actor) OR support_private.is_blocked(d.caller_id) THEN RETURN NULL; END IF;
  UPDATE public.presence SET is_busy=true WHERE user_id=actor AND is_online AND NOT is_busy AND (CASE WHEN d.fs_session_id IS NOT NULL THEN EXISTS (SELECT 1 FROM support_private.fs_package_listeners ff WHERE ff.session_id=d.fs_session_id AND ff.user_id=actor AND ff.enabled) ELSE (CASE d.media WHEN 'audio' THEN accepts_audio WHEN 'video' THEN accepts_video ELSE false END) END) AND NOT EXISTS (SELECT 1 FROM support_private.call_answer_reservations r WHERE r.listener_id=actor AND r.hold_until>clock_timestamp() AND r.dispatch_id<>d.id) AND support_private.presence_reachable(actor,last_seen);
  IF NOT FOUND THEN RETURN NULL; END IF;
  INSERT INTO public.calls(caller_id,listener_id) VALUES (d.caller_id,actor) RETURNING id INTO accepted_call;
  UPDATE public.cash_dispatches SET state='connected',listener_id=actor,call_id=accepted_call,accepted_at=clock_timestamp() WHERE id=d.id;
  UPDATE public.cash_offers SET state='closed' WHERE dispatch_id=d.id AND state='ringing';
  RETURN accepted_call;
END;
$function$;

CREATE OR REPLACE FUNCTION public.cash_reserve_call_answer(p_dispatch uuid, p_token uuid, p_release boolean DEFAULT false)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor uuid := auth.uid();
  d public.cash_dispatches%rowtype;
begin
  if actor is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if not exists (select 1 from public.cash_offers where dispatch_id = p_dispatch and listener_id = actor) then return 'unavailable'; end if;
  select * into d from public.cash_dispatches where id = p_dispatch for update;
  if p_release then
    delete from support_private.call_answer_reservations where dispatch_id = p_dispatch and listener_id = actor and token = p_token;
    return 'released';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(actor::text, 2));
  if EXISTS (SELECT 1 FROM support_private.call_answer_reservations r WHERE r.listener_id=actor AND r.hold_until>clock_timestamp() AND r.dispatch_id<>p_dispatch) then return 'held'; end if;
  if d.listener_id is distinct from actor and d.state = 'connected' then return 'taken'; end if;
  if d.state is distinct from 'ringing' or d.expires_at <= clock_timestamp()
    or support_private.is_blocked(actor) or support_private.is_blocked(d.caller_id)
    or not exists (select 1 from public.cash_offers where dispatch_id = p_dispatch and listener_id = actor and state = 'ringing')
    or not exists (select 1 from public.presence where user_id = actor and is_online and not is_busy and (CASE WHEN d.fs_session_id IS NOT NULL THEN EXISTS (SELECT 1 FROM support_private.fs_package_listeners ff WHERE ff.session_id=d.fs_session_id AND ff.user_id=actor AND ff.enabled) ELSE (CASE d.media WHEN 'audio' THEN accepts_audio WHEN 'video' THEN accepts_video ELSE false END) END) and support_private.presence_reachable(actor,last_seen))
  then return 'unavailable'; end if;

  insert into support_private.call_answer_reservations as r (dispatch_id,listener_id,token,hold_until)
    values (d.id, actor, p_token, least(d.expires_at, clock_timestamp() + interval '12 seconds'))
    on conflict (dispatch_id) do update set listener_id = excluded.listener_id, token = excluded.token, hold_until = excluded.hold_until
    where r.hold_until <= clock_timestamp();
  if found then return 'reserved'; end if;
  return 'held';
end;
$function$;

CREATE OR REPLACE FUNCTION public.cash_incoming()
 RETURNS SETOF cash_offers
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE actor uuid:=auth.uid();
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=actor AND role='b') THEN RETURN; END IF;
  PERFORM support_private.cash_reap(actor);
  RETURN QUERY SELECT o.* FROM public.cash_offers o JOIN public.presence s ON s.user_id=o.listener_id
    WHERE o.listener_id=actor AND o.state='ringing' AND NOT safety.is_blocked_pair_media(actor, o.caller_id, o.media) AND s.is_online AND NOT s.is_busy
    AND (CASE WHEN EXISTS (SELECT 1 FROM public.cash_dispatches fd WHERE fd.id=o.dispatch_id AND fd.fs_session_id IS NOT NULL) THEN EXISTS (SELECT 1 FROM public.cash_dispatches fd JOIN support_private.fs_package_listeners ff ON ff.session_id=fd.fs_session_id WHERE fd.id=o.dispatch_id AND ff.user_id=o.listener_id AND ff.enabled) ELSE (CASE o.media WHEN 'audio' THEN s.accepts_audio WHEN 'video' THEN s.accepts_video ELSE false END) END)
    AND expires_at>clock_timestamp() AND NOT growth.on_break(actor) ORDER BY expires_at,dispatch_id LIMIT 1;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_fs_save_session(p_id uuid, p_name text, p_seconds integer, p_guest_paisa integer, p_listener_paisa integer, p_mode text, p_active boolean, p_reason text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          declare actor uuid := admin_core.require('rates.manage'); rid uuid := p_id;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          begin
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required'; end if;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              if p_id is null then
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  insert into support_private.fs_sessions(name, seconds, guest_paisa, listener_paisa, charge_mode, active)
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        values (btrim(p_name), p_seconds, p_guest_paisa, p_listener_paisa, p_mode, coalesce(p_active, true)) returning id into rid;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          else
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              update support_private.fs_sessions set name = btrim(p_name), seconds = p_seconds, guest_paisa = p_guest_paisa,
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    listener_paisa = p_listener_paisa, charge_mode = p_mode, active = coalesce(p_active, active), updated_at = now() where id = p_id and deleted_at is null;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          end if;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            perform admin_core.write_audit(actor, 'fs_session.save', 'fs_session', rid::text, p_reason, null,
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                jsonb_build_object('name', p_name, 'seconds', p_seconds, 'guest_paisa', p_guest_paisa, 'listener_paisa', p_listener_paisa, 'mode', p_mode, 'active', p_active), 'rpc');
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  return rid;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  end $function$;

CREATE OR REPLACE FUNCTION public.admin_fs_overview()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid := admin_core.require('rates.read');
begin
  return jsonb_build_object('sessions',coalesce((select jsonb_agg(
    (to_jsonb(s)-'updated_at') || jsonb_build_object('listeners',coalesce((
      select jsonb_agg(jsonb_build_object('id',p.id,'nickname',p.nickname,'online',s.active and exists (select 1 from support_private.fs_online_listeners(null,s.id) o where o=p.id)) order by p.nickname,p.id)
      from support_private.fs_package_listeners f join public.profiles p on p.id=f.user_id
      where f.session_id=s.id and f.enabled and p.role='b' and p.phone not like 'deleted:%'
    ),'[]'::jsonb)) order by s.created_at) from support_private.fs_sessions s where s.deleted_at is null),'[]'::jsonb),'listeners','[]'::jsonb);
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_fs_package_action(p_id uuid,p_action text,p_on boolean,p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
declare actor uuid := admin_core.require('rates.manage');
begin
  if char_length(btrim(coalesce(p_reason,'')))<3 then raise exception 'reason_required'; end if;
  case p_action
    when 'list' then
      update support_private.fs_sessions set list_open=p_on,updated_at=now() where id=p_id and deleted_at is null;
    when 'active' then
      update support_private.fs_sessions set active=p_on,updated_at=now() where id=p_id and deleted_at is null;
    when 'delete' then
      update support_private.fs_sessions set active=false,list_open=false,deleted_at=now(),updated_at=now() where id=p_id and deleted_at is null;
    else raise exception 'Invalid package action';
  end case;
  if not found then raise exception 'not_found' using errcode='P0002'; end if;
  perform admin_core.write_audit(actor,'fs_session.'||p_action,'fs_session',p_id::text,p_reason,null,jsonb_build_object('enabled',p_on),'rpc');
end;
$$;
CREATE OR REPLACE FUNCTION public.admin_fs_save_package(p_id uuid,p_name text,p_seconds integer,p_guest_paisa integer,p_listener_paisa integer,p_mode text,p_active boolean,p_reason text,p_listener_consent_text text,p_guest_info text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
declare actor uuid := admin_core.require('rates.manage'); rid uuid; previous jsonb; updated jsonb;
begin
  if p_id is not null then
    select jsonb_build_object('listener_consent_text',s.listener_consent_text,'guest_info',s.guest_info) into previous
    from support_private.fs_sessions s where s.id=p_id and s.deleted_at is null for update;
  end if;
  rid := public.admin_fs_save_session(p_id,p_name,p_seconds,p_guest_paisa,p_listener_paisa,p_mode,p_active,p_reason);
  update support_private.fs_sessions set listener_consent_text=btrim(coalesce(p_listener_consent_text,'')),
    guest_info=btrim(coalesce(p_guest_info,''))
    where id=rid returning jsonb_build_object('listener_consent_text',listener_consent_text,'guest_info',guest_info) into updated;
  if updated is distinct from previous then
    perform admin_core.write_audit(actor,'fs_session.copy','fs_session',rid::text,p_reason,previous,updated,'rpc');
  end if;
  return rid;
end;
$$;
revoke all on function public.admin_fs_save_package(uuid,text,integer,integer,integer,text,boolean,text,text,text) from public,anon,authenticated;
grant execute on function public.admin_fs_save_package(uuid,text,integer,integer,integer,text,boolean,text,text,text) to authenticated;

revoke all on function public.fs_set_package_enabled(uuid,boolean,text) from public,anon,authenticated;
grant execute on function public.fs_set_package_enabled(uuid,boolean,text) to authenticated;
revoke all on function public.fs_package_direct_listeners(uuid) from public,anon,authenticated;
grant execute on function public.fs_package_direct_listeners(uuid) to authenticated;
revoke all on function public.admin_fs_package_action(uuid,text,boolean,text) from public,anon,authenticated;
grant execute on function public.admin_fs_package_action(uuid,text,boolean,text) to authenticated;
revoke all on function support_private.fs_online_listeners(uuid,uuid) from public,anon,authenticated;
CREATE OR REPLACE FUNCTION support_private.fs_close(p_id uuid, p_when timestamp with time zone)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
                                                                                                                                                                                                                                                                                                                      perform support_private.cash_post(d.caller_id, 'refund', refund, d.id, 'সেশন প্যাকেজের অব্যবহৃত অংশ ফেরত');
                                                                                                                                                                                                                                                                                                                              end if;
                                                                                                                                                                                                                                                                                                                                    end if;
                                                                                                                                                                                                                                                                                                                                          charge := d.fs_guest_paisa - refund;
                                                                                                                                                                                                                                                                                                                                              else
                                                                                                                                                                                                                                                                                                                                                    select balance_paisa into bal from public.cash_wallets where user_id = d.caller_id for update;
                                                                                                                                                                                                                                                                                                                                                          charge := least(d.fs_guest_paisa::bigint, coalesce(bal, 0),
                                                                                                                                                                                                                                                                                                                                                                  round(d.fs_guest_paisa::numeric * (((elapsed + 59) / 60) * 60) / d.fs_seconds)::bigint);
                                                                                                                                                                                                                                                                                                                                                                        perform support_private.cash_post(d.caller_id, 'charge', -charge, d.id, 'সেশন প্যাকেজ চার্জ');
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
                                                                                                                                                                                                                                                                                                                                                                                                                end $function$;
CREATE OR REPLACE FUNCTION support_private.fs_confirm(p_id uuid, p_started timestamp with time zone)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
                                                                                                                                                                declare d public.cash_dispatches%rowtype; bal bigint; secs int;
                                                                                                                                                                begin
                                                                                                                                                                  select * into strict d from public.cash_dispatches where id = p_id for update;
                                                                                                                                                                    select balance_paisa into bal from public.cash_wallets where user_id = d.caller_id for update;
                                                                                                                                                                      bal := coalesce(bal, 0);
                                                                                                                                                                        if d.fs_mode = 'full' then
                                                                                                                                                                            if bal < d.fs_guest_paisa then perform support_private.cash_close(p_id, p_started); return p_started; end if;
                                                                                                                                                                                perform support_private.cash_post(d.caller_id, 'charge', -d.fs_guest_paisa, d.id, 'সেশন প্যাকেজ চার্জ');
                                                                                                                                                                                    secs := d.fs_seconds;
                                                                                                                                                                                      else
                                                                                                                                                                                          secs := case when bal >= d.fs_guest_paisa then d.fs_seconds
                                                                                                                                                                                                else (floor(bal * d.fs_seconds::numeric / d.fs_guest_paisa / 60) * 60)::int end;
                                                                                                                                                                                                    if secs < 60 then perform support_private.cash_close(p_id, p_started); return p_started; end if;
                                                                                                                                                                                                      end if;
                                                                                                                                                                                                        update public.cash_dispatches set media_at = p_started, free_seconds = 0, stop_at = p_started + make_interval(secs => secs)
                                                                                                                                                                                                            where id = p_id returning stop_at into d.stop_at;
                                                                                                                                                                                                              return d.stop_at;
                                                                                                                                                                                                              end $function$;
CREATE OR REPLACE FUNCTION native_push.fs_ring_label(p_seconds integer, p_paisa bigint)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  with a as (select ('⭐ সেশন প্যাকেজ' || E'\n') l1,
    (case when p_paisa % 100 = 0 then (p_paisa / 100)::text else to_char(p_paisa / 100.0, 'FM999999990.00') end) tk,
    (p_seconds / 60)::text mn)
  select case
    when char_length(l1 || mn || ' মিনিট · ৳' || tk || ' পাবেন') <= 40 then l1 || mn || ' মিনিট · ৳' || tk || ' পাবেন'
    when char_length(l1 || mn || ' মিনিট · ৳' || tk) <= 40 then l1 || mn || ' মিনিট · ৳' || tk
    else l1 || '৳' || tk || ' পাবেন' end from a;
$function$;
CREATE OR REPLACE FUNCTION support_private.call_summary_dispatch()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  secs integer; spent bigint; earned bigint; kind_label text;
begin
  begin
    secs := greatest(0, floor(extract(epoch from
      least(coalesce(new.closed_at, now()), coalesce(new.stop_at, coalesce(new.closed_at, now()))) - new.media_at))::integer);
    if new.fs_session_id is not null and new.fs_seconds is not null then secs := least(secs, new.fs_seconds); end if;
    select greatest(0, -coalesce(sum(paisa) filter (where user_id = new.caller_id and kind in ('charge', 'refund')), 0)),
           greatest(0, coalesce(sum(paisa) filter (where user_id = new.listener_id and kind = 'earning'), 0))
      into spent, earned from public.cash_ledger where source = new.id;
    kind_label := case when new.fs_session_id is not null then 'সেশন প্যাকেজ'
                       when new.media = 'video' then 'ভিডিও সেশন' else 'অডিও সেশন' end;
    perform support_private.call_summary_send(new.listener_id, 'call_summary:' || new.id::text || ':listener',
      E'সেশন শেষ হয়েছে\nধরন: ' || kind_label || E'\nসময়: ' || secs || E' সেকেন্ড\nআপনার আয়: ৳' || support_private.call_summary_taka(earned));
    perform support_private.call_summary_send(new.caller_id, 'call_summary:' || new.id::text || ':guest',
      E'সেশন শেষ হয়েছে\nধরন: ' || kind_label || E'\nসময়: ' || ((secs + 59) / 60) || E' মিনিট\nআপনার খরচ: ৳' || support_private.call_summary_taka(spent));
  exception when others then
    null;
  end;
  return null;
end $function$;
commit;
