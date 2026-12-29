-- 77_web_guests_admin.sql — admin page "ওয়েব গেস্ট": website visitors, their phone details, and why a 2nd free call was blocked (GK 2026-12-29).
-- Paste in the LIVE Supabase SQL Editor AFTER 76. Safe to run twice. Rollback: 77_web_guests_admin_rollback.sql.
--
--  * Stores readable device details (phone model, system, browser, screen) sent by the website from now on. Older rows only have hashes: no model.
--  * Stores WHY a device was blocked (same browser / same phone + IP / IP limit / daily limit) and which earlier account used the free minute.
--  * New admin function admin_web_guests(day, offset): counts + one row per visitor for a Dhaka day. Read only. Menu "Web guests" (See only).
--  * The website keeps working with or without this file: the old 2-argument call still works (the new 3rd argument has a default).
--  * Nothing runs on a timer; the admin page reads when it is opened or when a day is picked.
begin;

alter table webvisitor.devices
  add column if not exists info jsonb,
  add column if not exists block_reason text,
  add column if not exists blocked_by uuid;

-- Same function as 76 plus: p_info (readable details) and the block reason. Old 2-argument calls still work.
drop function if exists public.web_visitor_register_device(text, text);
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

-- Same trigger function as 76 plus the block reason. Never blocks a call (errors are swallowed).
create or replace function webvisitor.on_free_used()
returns trigger language plpgsql security definer set search_path = '' as $$
declare me webvisitor.devices;
begin
  begin
    if new.used_seconds <= 0 then return new; end if;
    update webvisitor.devices set claimed = true, claimed_at = now()
      where user_id = new.user_id and day = new.usage_date and not claimed and not blocked
      returning * into me;
    if not found then return new; end if;
    update webvisitor.devices d set blocked = true, blocked_by = me.user_id,
        block_reason = case when me.browser_id is not null and d.browser_id = me.browser_id then 'same_browser' else 'same_phone_ip' end
      where d.day = me.day and d.user_id <> me.user_id and not d.claimed and not d.blocked
        and ((me.browser_id is not null and d.browser_id = me.browser_id)
          or (me.fp is not null and d.fp = me.fp and me.ip is not null and d.ip = me.ip));
    insert into public.daily_free_usage(user_id, usage_date, used_seconds)
      select d.user_id, d.day, 60 from webvisitor.devices d
      where d.day = me.day and d.blocked and d.user_id <> me.user_id
        and ((me.browser_id is not null and d.browser_id = me.browser_id)
          or (me.fp is not null and d.fp = me.fp and me.ip is not null and d.ip = me.ip))
    on conflict (user_id, usage_date) do update set used_seconds = greatest(public.daily_free_usage.used_seconds, 60), updated_at = now();
  exception when others then
    null;
  end;
  return new;
end;
$$;

-- Admin page data for one Dhaka day: counts + one row per website visitor (newest first, 30 per page). Read only.
create or replace function public.admin_web_guests(p_day date default null, p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := admin_core.require('users.read');
  d date := coalesce(p_day, (now() at time zone 'Asia/Dhaka')::date);
  result jsonb;
begin
  with v as (
    select dv.user_id, dv.browser_id, dv.fp, dv.ip, dv.info, dv.claimed, dv.blocked, dv.block_reason, dv.blocked_by, p.created_at as joined_at
    from webvisitor.devices dv join public.profiles p on p.id = dv.user_id
    where dv.day = d and p.phone like 'visitor-%'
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
    'called', (select count(*) from full_rows where jsonb_array_length(calls) > 0),
    'blocked', (select count(*) from full_rows where blocked),
    'registered', (select count(*) from full_rows where reg_at is not null),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
      'user_id', user_id, 'joined_at', joined_at, 'ip', ip, 'browser_id', browser_id, 'fp', fp, 'info', info,
      'status', case when blocked then 'blocked' when claimed then 'used' else 'none' end,
      'reason', block_reason, 'by_joined_at', by_joined, 'by_info', by_info,
      'calls', calls, 'registered_name', reg_name, 'registered_at', reg_at) order by joined_at desc) from page), '[]'::jsonb)
  ) into result;
  return result;
end;
$$;

-- Menu "Web guests" (See only). Admins who can see Users & Listeners today get it too; nobody else.
insert into admin_core.menu_catalog (id, label, category, sort, has_edit, legacy_read, legacy_edit, derive_view, derive_edit)
values ('webguests', 'Web guests', 'users', 26, false, array['users.read']::text[], array[]::text[], array['users.read']::text[], array[]::text[])
on conflict (id) do update set label = excluded.label, category = excluded.category, sort = excluded.sort,
  has_edit = excluded.has_edit, legacy_read = excluded.legacy_read, legacy_edit = excluded.legacy_edit,
  derive_view = excluded.derive_view, derive_edit = excluded.derive_edit;
insert into admin_core.menu_map (fn, menu, is_write, need_perm) values ('admin_web_guests', 'webguests', false, false)
on conflict do nothing;
update admin_core.staff_access a
set permissions = array(select distinct x from unnest(a.permissions || array['m.webguests:view']::text[]) x)
where ('m.users:view' = any(a.permissions) or 'm.users:edit' = any(a.permissions)) and not ('m.webguests:view' = any(a.permissions));

revoke all on function public.web_visitor_register_device(text, text, jsonb), public.admin_web_guests(date, integer) from public, anon;
grant execute on function public.web_visitor_register_device(text, text, jsonb), public.admin_web_guests(date, integer) to authenticated;
revoke all on function webvisitor.on_free_used() from public, anon, authenticated;
commit;
