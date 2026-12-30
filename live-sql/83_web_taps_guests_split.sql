-- 83_web_taps_guests_split.sql — (1) every call-button tap on the website is counted AT the tap (before any microphone answer, also when the person leaves),
-- (2) admin page "অতিথি" (was "ওয়েব গেস্ট") shows connected calls and taps that did not connect in ONE list, newest first, with the reason,
-- (3) people who did not register ("visitor-%" accounts) leave the admin Users list "All"/"Guest" and have their own chip "অতিথি",
-- (4) every page open is recorded once (webvisitor.visits) and the page reports ONCE when the person leaves or hides the page: how long they stayed, what they tapped
--     (audio, video, register, login), the step where they left. A visit with no leave report is shown as "not known", never as 0 seconds. No typed text, name or phone number.
-- Paste in the LIVE Supabase SQL Editor AFTER 82. Safe to run twice. Rollback: 83_web_taps_guests_split_rollback.sql.
-- No billing / call rule / reset button is touched. No account or call is deleted.
--  * webvisitor.taps: one small row per tap (day, time, browser ID, fingerprint, IP, audio/video, device details, outcome, how many ms the microphone answer took).
--    web_visitor_tap() (public) writes the row, web_visitor_tap_done() (public) later adds the outcome. Hard limits: 30 taps per browser per day, 5000 per day in total,
--    only fixed outcome words are accepted, short text only; any other input is ignored without an error.
--  * admin_web_guests keeps all its old keys and adds: taps (total taps of the day), per-row tap {outcome, ms}, tap_rows now = taps that have no account (+ the old tap_fails rows).
--  * admin_list_users: group '' (All) and 'a' (Guest) no longer include visitor accounts; new group 'visitor' = visitor accounts. Everything else is the same.
begin;

create table if not exists webvisitor.taps (
  id uuid primary key default gen_random_uuid(),
  day date not null default ((now() at time zone 'Asia/Dhaka')::date),
  at timestamptz not null default now(),
  browser_id text not null,
  fp text,
  ip text,
  media text not null check (media in ('audio', 'video')),
  info jsonb,
  outcome text,
  outcome_ms integer,
  user_id uuid
);
create index if not exists taps_day_at_idx on webvisitor.taps (day, at desc);
create index if not exists taps_browser_idx on webvisitor.taps (browser_id, day);
create index if not exists taps_user_idx on webvisitor.taps (user_id) where user_id is not null;
alter table webvisitor.taps add column if not exists visit_id uuid;
alter table webvisitor.taps enable row level security;

create table if not exists webvisitor.visits (
  id uuid primary key default gen_random_uuid(),
  day date not null default ((now() at time zone 'Asia/Dhaka')::date),
  at timestamptz not null default now(),
  browser_id text not null,
  ip text,
  info jsonb,
  seconds integer,           -- null until the page reports (then "not known")
  steps text[] not null default '{}',
  last_step text,
  reports integer not null default 0,
  reported_at timestamptz
);
create index if not exists visits_day_at_idx on webvisitor.visits (day, at desc);
alter table webvisitor.visits enable row level security;
revoke all on webvisitor.visits from public, anon, authenticated;
create index if not exists taps_visit_idx on webvisitor.taps (visit_id) where visit_id is not null;
revoke all on webvisitor.taps from public, anon, authenticated;

create or replace function webvisitor.clean_info(p_info jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select nullif(jsonb_strip_nulls(jsonb_build_object(
    'model', nullif(left(btrim(coalesce(p_info->>'model', '')), 60), ''),
    'os', nullif(left(btrim(coalesce(p_info->>'os', '')), 30), ''),
    'os_version', nullif(left(btrim(coalesce(p_info->>'os_version', '')), 30), ''),
    'browser', nullif(left(btrim(coalesce(p_info->>'browser', '')), 30), ''),
    'browser_version', nullif(left(btrim(coalesce(p_info->>'browser_version', '')), 30), ''),
    'screen', nullif(left(btrim(coalesce(p_info->>'screen', '')), 20), ''),
    'country', nullif(left(btrim(coalesce(p_info->>'country', '')), 60), ''),
    'region', nullif(left(btrim(coalesce(p_info->>'region', '')), 60), ''),
    'city', nullif(left(btrim(coalesce(p_info->>'city', '')), 60), ''),
    'net', nullif(left(btrim(coalesce(p_info->>'net', '')), 60), ''),
    'mobile', case when p_info->>'mobile' in ('true', 'false') then (p_info->>'mobile')::boolean end)), '{}'::jsonb);
$$;

create or replace function webvisitor.client_ip()
returns text language plpgsql stable set search_path = '' as $$
declare hdr jsonb := '{}'::jsonb; ip text;
begin
  begin hdr := coalesce(nullif(current_setting('request.headers', true), '')::jsonb, '{}'::jsonb);
  exception when others then hdr := '{}'::jsonb; end;
  ip := coalesce(nullif(btrim(hdr->>'cf-connecting-ip'), ''), nullif(btrim(split_part(coalesce(hdr->>'x-forwarded-for', ''), ',', 1)), ''));
  if ip like '%:%' then ip := coalesce((regexp_match(lower(ip), '^([0-9a-f]{1,4}:[0-9a-f]{1,4}:[0-9a-f]{1,4}:[0-9a-f]{1,4})'))[1], ip); end if;
  return left(ip, 60);
end;
$$;

-- Written at the tap itself. Returns the tap id, or null when a limit is reached / the input is not valid (the page then simply goes on).
drop function if exists public.web_visitor_tap(text, text, text, jsonb);
create or replace function public.web_visitor_tap(p_browser text, p_fp text, p_media text, p_info jsonb default null, p_visit uuid default null)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'Asia/Dhaka')::date;
  b text := nullif(left(btrim(coalesce(p_browser, '')), 80), '');
  f text := nullif(left(btrim(coalesce(p_fp, '')), 80), '');
  m text := case when p_media in ('audio', 'video') then p_media end;
  new_id uuid;
begin
  if b is null or m is null then return null; end if;
  if (select count(*) from webvisitor.taps where day = today) >= 5000 then return null; end if;
  if (select count(*) from webvisitor.taps where day = today and browser_id = b) >= 30 then return null; end if;
  insert into webvisitor.taps(day, browser_id, fp, ip, media, info, visit_id)
  values (today, b, f, webvisitor.client_ip(), m,
    case when p_info is not null and jsonb_typeof(p_info) = 'object' then webvisitor.clean_info(p_info) end,
    (select v.id from webvisitor.visits v where v.id = p_visit and v.browser_id = b))
  returning id into new_id;
  return new_id;
exception when others then
  return null;
end;
$$;
revoke all on function public.web_visitor_tap(text, text, text, jsonb, uuid) from public;
grant execute on function public.web_visitor_tap(text, text, text, jsonb, uuid) to anon, authenticated;

-- Adds the outcome (and later details such as the area) to a tap written in the last hour. An outcome is set once; the only change allowed later is
-- "no answer in 10 s" -> "call" (the person pressed Allow late and the call went on).
create or replace function public.web_visitor_tap_done(p_id uuid, p_outcome text, p_ms integer default null, p_info jsonb default null)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  o text := case when p_outcome in ('call', 'mic_denied_before', 'mic_instant', 'mic_blocked', 'mic_timeout', 'mic_missing', 'error') then p_outcome end;
  uid uuid := auth.uid();
  link uuid := null;
begin
  if p_id is null then return; end if;
  if uid is not null and exists (select 1 from public.profiles where id = uid and phone like 'visitor-%') then link := uid; end if;
  update webvisitor.taps t set
    outcome = coalesce(o, t.outcome),
    outcome_ms = case when o is not null then least(greatest(coalesce(p_ms, 0), 0), 600000) else t.outcome_ms end,
    info = case when p_info is not null and jsonb_typeof(p_info) = 'object'
      then coalesce(t.info, '{}'::jsonb) || coalesce(webvisitor.clean_info(p_info), '{}'::jsonb) else t.info end,
    user_id = coalesce(link, t.user_id)
  where t.id = p_id and t.at > now() - interval '1 hour'
    and (t.outcome is null or (t.outcome = 'mic_timeout' and o = 'call') or o is null);
exception when others then
  null;
end;
$$;
revoke all on function public.web_visitor_tap_done(uuid, text, integer, jsonb) from public;
grant execute on function public.web_visitor_tap_done(uuid, text, integer, jsonb) to anon, authenticated;


-- The call the website already makes once per page open (web_visitor_config) now also writes ONE visit row and returns its id. No extra request.
drop function if exists public.web_visitor_config(text);
create or replace function public.web_visitor_config(p_browser text default null, p_info jsonb default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'Asia/Dhaka')::date;
  b text := nullif(left(btrim(coalesce(p_browser, '')), 80), '');
  on_ boolean;
  vid uuid := null;
begin
  on_ := coalesce((select f.enabled and not f.kill_switch and f.rollout_percent > 0 from growth.feature_flags f where f.key = 'web.visitor_call'), false);
  if b is not null then
    begin
      insert into webvisitor.open_totals(day, opens) values (today, 1) on conflict (day) do update set opens = webvisitor.open_totals.opens + 1;
      if (select count(*) from webvisitor.opens where day = today) < 20000 then
        insert into webvisitor.opens(day, browser_id) values (today, b) on conflict do nothing;
      end if;
      if (select count(*) from webvisitor.visits where day = today) < 20000 then
        insert into webvisitor.visits(day, browser_id, ip, info)
        values (today, b, webvisitor.client_ip(), case when p_info is not null and jsonb_typeof(p_info) = 'object' then webvisitor.clean_info(p_info) end)
        returning id into vid;
      end if;
    exception when others then null;
    end;
  end if;
  return jsonb_build_object('enabled', on_, 'visit', vid);
end;
$$;
revoke all on function public.web_visitor_config(text, jsonb) from public;
grant execute on function public.web_visitor_config(text, jsonb) to anon, authenticated;

-- The page reports when the person hides or leaves it (at most 8 reports per visit): seconds on the page, the words of what was tapped, the step where they were.
-- Only fixed words are kept; anything else is dropped.
create or replace function public.web_visitor_visit(p_id uuid, p_seconds integer, p_steps text[] default null, p_last text default null)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  if p_id is null then return; end if;
  update webvisitor.visits v set
    seconds = least(greatest(coalesce(p_seconds, 0), 0), 86400),
    steps = coalesce((select array_agg(w) from (select w from unnest(p_steps) with ordinality as x(w, n)
      where w in ('audio', 'video', 'mic_ok', 'mic_fail', 'connected', 'call_end', 'register', 'login') order by n limit 20) y), '{}'::text[]),
    last_step = case when p_last in ('landing', 'mic', 'call', 'after_call', 'register', 'login') then p_last else v.last_step end,
    reports = v.reports + 1, reported_at = now()
  where v.id = p_id and v.at > now() - interval '12 hours' and v.reports < 8;
exception when others then
  null;
end;
$$;
revoke all on function public.web_visitor_visit(uuid, integer, text[], text) from public;
grant execute on function public.web_visitor_visit(uuid, integer, text[], text) to anon, authenticated;

-- Admin page "অতিথি": same keys as before + taps / per-row tap. tap_rows = taps without an account (+ the older tap_fails rows), newest first, only on the first page.
create or replace function public.admin_web_guests(p_day date default null, p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := admin_core.require('users.read');
  d date := coalesce(p_day, (now() at time zone 'Asia/Dhaka')::date);
  result jsonb;
begin
  with v as (
    select p.id as user_id, dv.browser_id, dv.fp, dv.ip, dv.info, coalesce(dv.claimed, false) as claimed, coalesce(dv.blocked, false) as blocked,
      dv.block_reason, dv.blocked_by, coalesce(dv.ends, '[]'::jsonb) as ends, p.created_at as joined_at, (dv.user_id is null) as no_device
    from public.profiles p left join webvisitor.devices dv on dv.user_id = p.id and dv.day = d
    where p.phone like 'visitor-%'
      and p.created_at >= (d::timestamp at time zone 'Asia/Dhaka') and p.created_at < ((d + 1)::timestamp at time zone 'Asia/Dhaka')
  ), calls as (
    select c.caller_id as user_id,
      jsonb_agg(jsonb_build_object('media', c.media, 'at', c.media_at,
        'seconds', greatest(0, floor(extract(epoch from (least(coalesce(c.closed_at, now()), coalesce(c.stop_at, now())) - c.media_at)))::int),
        'listener', l.nickname) order by c.media_at) as list
    from public.cash_dispatches c left join public.profiles l on l.id = c.listener_id
    where c.media_at is not null and c.caller_id in (select user_id from v)
    group by c.caller_id
  ), full_rows as (
    select v.*, coalesce(calls.list, '[]'::jsonb) as calls, reg.nickname as reg_name, reg.created_at as reg_at,
      byv.joined_at as by_joined, byv.info as by_info,
      case when tp.id is not null then jsonb_build_object('outcome', tp.outcome, 'ms', tp.outcome_ms, 'at', tp.at, 'media', tp.media) end as tap,
      case when tvi.id is not null then jsonb_build_object('at', tvi.at, 'seconds', tvi.seconds, 'steps', tvi.steps, 'last', tvi.last_step) end as visit
    from v
    left join calls on calls.user_id = v.user_id
    left join lateral (
      select p2.nickname, p2.created_at
      from webvisitor.devices d2 join public.profiles p2 on p2.id = d2.user_id
      where v.browser_id is not null and d2.browser_id = v.browser_id and p2.phone not like 'visitor-%' and p2.created_at >= v.joined_at
      order by p2.created_at limit 1) reg on true
    left join lateral (
      select t.id, t.outcome, t.outcome_ms, t.at, t.media, t.visit_id from webvisitor.taps t where t.user_id = v.user_id order by t.at desc limit 1) tp on true
    left join webvisitor.visits tvi on tvi.id = tp.visit_id
    left join v byv on byv.user_id = v.blocked_by
  ), page as (
    select * from full_rows order by joined_at desc limit 30 offset greatest(coalesce(p_offset, 0), 0)
  ), loose as (
    select t.at, t.media, t.outcome, t.outcome_ms as ms, t.ip, t.browser_id, t.fp, t.info, false as legacy,
      case when t.outcome is not null then t.outcome when t.at < now() - interval '2 minutes' then 'left' else 'pending' end as shown,
      case when vi.id is not null then jsonb_build_object('at', vi.at, 'seconds', vi.seconds, 'steps', vi.steps, 'last', vi.last_step) end as visit
    from webvisitor.taps t left join webvisitor.visits vi on vi.id = t.visit_id
    where t.day = d and t.user_id is null
    union all
    select t.at, t.media, t.reason, null, t.ip, t.browser_id, t.fp, t.info, true, t.reason, null::jsonb
    from webvisitor.tap_fails t where t.day = d
  )
  select jsonb_build_object(
    'day', d,
    'visitors', (select count(*) from full_rows),
    'taps', (select count(*) from loose) + (select count(*) from full_rows where tap is null) + (select count(*) from webvisitor.taps t where t.day = d and t.user_id is not null),
    'tap_fails', (select count(*) from loose where shown not in ('call', 'pending')),
    'tap_rows', case when coalesce(p_offset, 0) > 0 then '[]'::jsonb else coalesce((select jsonb_agg(jsonb_build_object(
        'at', x.at, 'media', x.media, 'outcome', x.shown, 'ms', x.ms, 'legacy', x.legacy,
        'reason', case when x.shown in ('mic_missing', 'mic_timeout') then x.shown else 'mic_refused' end,
        'ip', x.ip, 'browser_id', x.browser_id, 'fp', x.fp, 'info', x.info, 'visit', x.visit) order by x.at desc)
      from (select * from loose order by at desc limit 150) x), '[]'::jsonb) end,
    'visits', (select count(*) from webvisitor.visits vv where vv.day = d),
    'visit_known', (select count(*) from webvisitor.visits vv where vv.day = d and vv.seconds is not null),
    'visit_avg', (select round(avg(vv.seconds))::int from webvisitor.visits vv where vv.day = d and vv.seconds is not null),
    'visit_rows', case when coalesce(p_offset, 0) > 0 then '[]'::jsonb else coalesce((select jsonb_agg(jsonb_build_object(
        'at', y.at, 'seconds', y.seconds, 'steps', y.steps, 'last', y.last_step, 'ip', y.ip, 'browser_id', y.browser_id, 'info', y.info) order by y.at desc)
      from (select * from webvisitor.visits vv where vv.day = d and not exists (select 1 from webvisitor.taps tt where tt.visit_id = vv.id) order by vv.at desc limit 150) y), '[]'::jsonb) end,
    'opens', coalesce((select t.opens from webvisitor.open_totals t where t.day = d), 0),
    'unique_opens', (select count(*) from webvisitor.opens o where o.day = d),
    'called', (select count(*) from full_rows where jsonb_array_length(calls) > 0),
    'blocked', (select count(*) from full_rows where blocked),
    'registered', (select count(*) from full_rows where reg_at is not null),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
      'user_id', user_id, 'joined_at', joined_at, 'ip', ip, 'browser_id', browser_id, 'fp', fp, 'info', info,
      'status', case when blocked then 'blocked' when claimed then 'used' else 'none' end,
      'reason', block_reason, 'no_device', no_device, 'ends', ends, 'by_joined_at', by_joined, 'by_info', by_info,
      'calls', calls, 'tap', tap, 'registered_name', reg_name, 'registered_at', reg_at) order by joined_at desc) from page), '[]'::jsonb)
  ) into result;
  return result;
end;
$$;
revoke all on function public.admin_web_guests(date, integer) from public, anon;
grant execute on function public.admin_web_guests(date, integer) to authenticated;

-- Admin Users list: visitor accounts (phone "visitor-%") are no longer in "All" or "Guest"; the group 'visitor' lists them. Same columns, same paging.
create or replace function public.admin_list_users(p_search text default ''::text, p_group text default ''::text, p_offset integer default 0)
 returns table(id uuid, nickname text, role text, is_verified boolean, created_at timestamp with time zone, balance integer, total_earned integer, total_spent integer, matching_count bigint)
 language plpgsql stable security definer set search_path to '' as $function$
declare
  search_term text := lower(left(btrim(coalesce(p_search, '')), 100));
  login_mobile text := case
    when search_term ~ '^[+]?(88)?01[3-9][0-9]{8}$' then right(search_term, 11)
    when search_term ~ '^1[3-9][0-9]{8}$' then '0' || search_term
  end;
  grp text := coalesce(p_group, '');
begin
  perform admin_core.require('users.read');
  if not public.is_admin() then raise exception 'Admin access required' using errcode = '42501'; end if;
  return query
    select p.id, p.nickname, p.role, p.is_verified, p.created_at,
           w.balance, w.total_earned, w.total_spent, count(*) over ()
    from public.profiles p
    left join public.wallets w on w.user_id = p.id
    where (case
        when grp = 'visitor' then p.role = 'a' and coalesce(p.phone, '') like 'visitor-%'
        when grp = '' or grp = 'a' then (grp = '' or p.role = 'a') and coalesce(p.phone, '') not like 'visitor-%'
        else p.role = grp end)
      and (search_term = '' or strpos(lower(p.nickname), search_term) > 0 or strpos(p.id::text, search_term) > 0
        or (login_mobile is not null and exists (
          select 1 from auth.users u
          where u.id = p.id
            and (u.phone in (login_mobile, '88' || login_mobile, '+88' || login_mobile, right(login_mobile, 10))
              or split_part(u.email, '@', 1) in (login_mobile, '88' || login_mobile, '+88' || login_mobile, right(login_mobile, 10)))
        )))
    order by p.created_at desc, p.id desc
    limit 25 offset greatest(coalesce(p_offset, 0), 0);
end;
$function$;

update admin_core.menu_catalog set label = 'অতিথি' where id = 'webguests';

commit;
