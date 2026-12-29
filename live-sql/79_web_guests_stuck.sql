-- 79_web_guests_stuck.sql — admin page "ওয়েব গেস্ট": show visitors who tapped a call button but never got to the call (mic refused / Facebook browser),
-- and keep the approximate area (78). Paste in the LIVE Supabase SQL Editor AFTER 77. Includes everything from 78, so 78 does not have to be run. Safe to run twice.
-- Rollback: 79_web_guests_stuck_rollback.sql.
--  * Device registration also stores "stuck: mic" when the microphone was refused (only that one word is accepted).
--  * New web_visitor_call_end(code, trail): the visitor page reports ONCE when a call ends (how it ended + a short trail of what the call screen did).
--    One small write per visitor call, nothing on a timer. The admin page shows it under each call ("শেষ হওয়ার কারণ").
--  * Page opens: web_visitor_config(p_browser) (the call the website already makes once per page open) now also counts the open and one browser once per day
--    (webvisitor.open_totals / webvisitor.opens, capped at 20000 browsers a day). No extra request. The admin page shows "পেজ খুলেছে". The old no-argument call still works.
--  * admin_web_guests lists every visitor account created that Dhaka day (not only those with a device record) and tells which have no device record.
begin;

create table if not exists webvisitor.opens (day date not null, browser_id text not null, primary key (day, browser_id));
create table if not exists webvisitor.open_totals (day date primary key, opens bigint not null default 0);
revoke all on webvisitor.opens, webvisitor.open_totals from public, anon, authenticated;

drop function if exists public.web_visitor_config();
create or replace function public.web_visitor_config(p_browser text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'Asia/Dhaka')::date;
  b text := nullif(left(btrim(coalesce(p_browser, '')), 80), '');
  on_ boolean;
begin
  on_ := coalesce((select f.enabled and not f.kill_switch and f.rollout_percent > 0 from growth.feature_flags f where f.key = 'web.visitor_call'), false);
  if b is not null then
    begin
      insert into webvisitor.open_totals(day, opens) values (today, 1) on conflict (day) do update set opens = webvisitor.open_totals.opens + 1;
      if (select count(*) from webvisitor.opens where day = today) < 20000 then
        insert into webvisitor.opens(day, browser_id) values (today, b) on conflict do nothing;
      end if;
    exception when others then null;
    end;
  end if;
  return jsonb_build_object('enabled', on_);
end;
$$;
revoke all on function public.web_visitor_config(text) from public;
grant execute on function public.web_visitor_config(text) to anon, authenticated;

alter table webvisitor.devices add column if not exists ends jsonb not null default '[]'::jsonb;

create or replace function public.web_visitor_call_end(p_end text, p_trail text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  today date := (now() at time zone 'Asia/Dhaka')::date;
  one jsonb := jsonb_build_object('at', now(), 'end', left(btrim(coalesce(p_end, '')), 30), 'trail', left(coalesce(p_trail, ''), 600));
begin
  if uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  update webvisitor.devices set ends = (case when jsonb_array_length(ends) >= 10 then ends - 0 else ends end) || jsonb_build_array(one)
    where user_id = uid and day = today
      and exists (select 1 from public.profiles where id = uid and phone like 'visitor-%');
end;
$$;
revoke all on function public.web_visitor_call_end(text, text) from public, anon;
grant execute on function public.web_visitor_call_end(text, text) to authenticated;

create or replace function public.web_visitor_register_device(p_browser text, p_fp text, p_info jsonb default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  today date := (now() at time zone 'Asia/Dhaka')::date;
  b text := nullif(left(btrim(coalesce(p_browser, '')), 80), '');
  f text := nullif(left(btrim(coalesce(p_fp, '')), 80), '');
  hdr jsonb := '{}'::jsonb;
  ip text;
  s webvisitor.settings;
  me webvisitor.devices;
  block boolean := false;
  why text;
  other uuid;
  info jsonb := null;
begin
  if uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if not exists (select 1 from public.profiles where id = uid and role = 'a') then
    return jsonb_build_object('free_blocked', false);
  end if;
  begin hdr := coalesce(nullif(current_setting('request.headers', true), '')::jsonb, '{}'::jsonb);
  exception when others then hdr := '{}'::jsonb; end;
  ip := coalesce(nullif(btrim(hdr->>'cf-connecting-ip'), ''), nullif(btrim(split_part(coalesce(hdr->>'x-forwarded-for', ''), ',', 1)), ''));
  if ip like '%:%' then ip := coalesce((regexp_match(lower(ip), '^([0-9a-f]{1,4}:[0-9a-f]{1,4}:[0-9a-f]{1,4}:[0-9a-f]{1,4})'))[1], ip); end if;
  ip := left(ip, 60);
  if p_info is not null and jsonb_typeof(p_info) = 'object' then
    info := jsonb_strip_nulls(jsonb_build_object(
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
      'stuck', case when p_info->>'stuck' = 'mic' then 'mic' end,
      'mobile', case when p_info->>'mobile' in ('true', 'false') then (p_info->>'mobile')::boolean end));
    if info = '{}'::jsonb then info := null; end if;
  end if;
  if b is null and f is null and ip is null then return jsonb_build_object('free_blocked', false); end if;

  perform pg_advisory_xact_lock(hashtextextended('webvisitor:' || uid::text, 9));
  insert into webvisitor.devices(user_id, day, browser_id, fp, ip, info) values (uid, today, b, f, ip, info)
  on conflict (user_id, day) do update set
    browser_id = coalesce(excluded.browser_id, webvisitor.devices.browser_id),
    fp = coalesce(excluded.fp, webvisitor.devices.fp),
    ip = coalesce(excluded.ip, webvisitor.devices.ip),
    info = coalesce(excluded.info, webvisitor.devices.info),
    seen_at = now()
  returning * into me;
  if me.claimed or me.blocked then return jsonb_build_object('free_blocked', me.blocked); end if;

  select * into s from webvisitor.settings;
  select d.user_id, case when me.browser_id is not null and d.browser_id = me.browser_id then 'same_browser' else 'same_phone_ip' end
    into other, why
    from webvisitor.devices d
    where d.day = today and d.user_id <> uid and d.claimed
      and ((me.browser_id is not null and d.browser_id = me.browser_id)
        or (me.fp is not null and d.fp = me.fp and me.ip is not null and d.ip = me.ip))
    order by d.claimed_at limit 1;
  if found then
    block := true;
  elsif me.ip is not null and (select count(*) from webvisitor.devices d where d.day = today and d.claimed and d.ip = me.ip) >= s.ip_daily_cap then
    block := true; why := 'ip_cap';
  elsif s.total_daily_cap is not null and (select count(*) from webvisitor.devices d where d.day = today and d.claimed) >= s.total_daily_cap then
    block := true; why := 'daily_cap';
  end if;

  if block then
    update webvisitor.devices set blocked = true, block_reason = why, blocked_by = other where user_id = uid and day = today;
    insert into public.daily_free_usage(user_id, usage_date, used_seconds) values (uid, today, 60)
    on conflict (user_id, usage_date) do update set used_seconds = greatest(public.daily_free_usage.used_seconds, 60), updated_at = now();
  end if;
  return jsonb_build_object('free_blocked', block);
end;
$$;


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
      byv.joined_at as by_joined, byv.info as by_info
    from v
    left join calls on calls.user_id = v.user_id
    left join lateral (
      select p2.nickname, p2.created_at
      from webvisitor.devices d2 join public.profiles p2 on p2.id = d2.user_id
      where v.browser_id is not null and d2.browser_id = v.browser_id and p2.phone not like 'visitor-%' and p2.created_at >= v.joined_at
      order by p2.created_at limit 1) reg on true
    left join v byv on byv.user_id = v.blocked_by
  ), page as (
    select * from full_rows order by joined_at desc limit 30 offset greatest(coalesce(p_offset, 0), 0)
  )
  select jsonb_build_object(
    'day', d,
    'visitors', (select count(*) from full_rows),
    'opens', coalesce((select t.opens from webvisitor.open_totals t where t.day = d), 0),
    'unique_opens', (select count(*) from webvisitor.opens o where o.day = d),
    'called', (select count(*) from full_rows where jsonb_array_length(calls) > 0),
    'blocked', (select count(*) from full_rows where blocked),
    'registered', (select count(*) from full_rows where reg_at is not null),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
      'user_id', user_id, 'joined_at', joined_at, 'ip', ip, 'browser_id', browser_id, 'fp', fp, 'info', info,
      'status', case when blocked then 'blocked' when claimed then 'used' else 'none' end,
      'reason', block_reason, 'no_device', no_device, 'ends', ends, 'by_joined_at', by_joined, 'by_info', by_info,
      'calls', calls, 'registered_name', reg_name, 'registered_at', reg_at) order by joined_at desc) from page), '[]'::jsonb)
  ) into result;
  return result;
end;
$$;


revoke all on function public.web_visitor_register_device(text, text, jsonb), public.admin_web_guests(date, integer) from public, anon;
grant execute on function public.web_visitor_register_device(text, text, jsonb), public.admin_web_guests(date, integer) to authenticated;
commit;
