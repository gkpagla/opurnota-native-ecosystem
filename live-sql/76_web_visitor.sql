-- 76_web_visitor.sql — website visitors can make ONE free 1-minute call without registering (GK 2026-12-29).
-- Paste in the LIVE Supabase SQL Editor. Safe to run twice.
-- Rollback: live-sql/76_web_visitor_rollback.sql
--
-- What it does (and does NOT do):
--  * Does NOT change any billing/call function. The regular daily free minute (daily_free_usage, 60 s per Dhaka day) is used as it is.
--  * The website creates a throw-away Guest account for a visitor (profile phone starts with "visitor-"). It uses the normal call path.
--  * "One free minute per phone per day": web logins send a browser ID + device fingerprint. The server remembers them per day.
--    When a device already used its free minute today (any account), every other account on that device gets today's free time set to
--    "used" (60 s) at once, so registering a real account the same day does not give a second free minute. Next Dhaka day = normal rule again.
--    Two more brakes: max free claims per IP per day (default 50: many people share one mobile-network IP) and an optional daily total (default none).
--  * Apps (APK) are not touched: they never register a web device, so nothing changes for them.
--  * Nothing runs on a timer: the checks run only when a web user signs in / creates the visitor account, and when free time is used.
--  * Admin switch: Maintenance page -> flag "web.visitor_call" (OFF = website shows the normal login page again).
--  * Tune: update webvisitor.settings set ip_daily_cap = 50, total_daily_cap = null;

create schema if not exists webvisitor;
revoke all on schema webvisitor from public, anon, authenticated;

create table if not exists webvisitor.settings (
  id boolean primary key default true check (id),
  ip_daily_cap integer not null default 50 check (ip_daily_cap between 1 and 100000),
  total_daily_cap integer check (total_daily_cap is null or total_daily_cap > 0)
);
insert into webvisitor.settings default values on conflict do nothing;

create table if not exists webvisitor.devices (
  user_id uuid not null references public.profiles(id) on delete cascade,
  day date not null,                       -- Asia/Dhaka day
  browser_id text,                         -- random ID kept in the browser (storage + cookie)
  fp text,                                 -- hash of phone model / screen / browser version
  ip text,                                 -- IPv4, or the first 64 bits of an IPv6 address
  claimed boolean not null default false,  -- this account used the day's free minute
  blocked boolean not null default false,  -- this device already used it today: free minute set to "used"
  claimed_at timestamptz,
  seen_at timestamptz not null default now(),
  primary key (user_id, day)
);
create index if not exists webvisitor_devices_browser on webvisitor.devices (day, browser_id) where browser_id is not null;
create index if not exists webvisitor_devices_fp on webvisitor.devices (day, fp, ip) where fp is not null;
create index if not exists webvisitor_devices_ip on webvisitor.devices (day, ip) where claimed;
alter table webvisitor.devices enable row level security;
alter table webvisitor.settings enable row level security;
revoke all on webvisitor.devices, webvisitor.settings from public, anon, authenticated;

-- Admin switch (Maintenance page lists every flag). ON by default: the website shows the visitor home once the new web is deployed.
insert into growth.feature_flags(key, enabled, rollout_percent, allowed_roles, min_app_version, kill_switch, description, locked_off)
values ('web.visitor_call', true, 100, array['a','b','admin'], '0.1.0', false,
  'Website: visitors can make one free 1-minute call without registering (once per phone per day). OFF = normal login page.', false)
on conflict (key) do nothing;

-- Public: does the website start visitors? (also false when the switch is killed)
create or replace function public.web_visitor_config()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('enabled', coalesce((select f.enabled and not f.kill_switch and f.rollout_percent > 0
    from growth.feature_flags f where f.key = 'web.visitor_call'), false));
$$;

-- Called by the website after every web sign-in/sign-up of a Guest (visitor or registered).
create or replace function public.web_visitor_register_device(p_browser text, p_fp text)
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
  if b is null and f is null and ip is null then return jsonb_build_object('free_blocked', false); end if;

  perform pg_advisory_xact_lock(hashtextextended('webvisitor:' || uid::text, 9));
  insert into webvisitor.devices(user_id, day, browser_id, fp, ip) values (uid, today, b, f, ip)
  on conflict (user_id, day) do update set
    browser_id = coalesce(excluded.browser_id, webvisitor.devices.browser_id),
    fp = coalesce(excluded.fp, webvisitor.devices.fp),
    ip = coalesce(excluded.ip, webvisitor.devices.ip),
    seen_at = now()
  returning * into me;
  if me.claimed or me.blocked then return jsonb_build_object('free_blocked', me.blocked); end if;

  select * into s from webvisitor.settings;
  if exists (select 1 from webvisitor.devices d where d.day = today and d.user_id <> uid and d.claimed
      and ((me.browser_id is not null and d.browser_id = me.browser_id)
        or (me.fp is not null and d.fp = me.fp and me.ip is not null and d.ip = me.ip))) then
    block := true;
  elsif me.ip is not null and (select count(*) from webvisitor.devices d where d.day = today and d.claimed and d.ip = me.ip) >= s.ip_daily_cap then
    block := true;
  elsif s.total_daily_cap is not null and (select count(*) from webvisitor.devices d where d.day = today and d.claimed) >= s.total_daily_cap then
    block := true;
  end if;

  if block then
    update webvisitor.devices set blocked = true where user_id = uid and day = today;
    insert into public.daily_free_usage(user_id, usage_date, used_seconds) values (uid, today, 60)
    on conflict (user_id, usage_date) do update set used_seconds = greatest(public.daily_free_usage.used_seconds, 60), updated_at = now();
  end if;
  return jsonb_build_object('free_blocked', block);
end;
$$;

-- When an account uses its free time, the same phone's other accounts of today lose theirs. Never blocks a call (errors are swallowed).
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
    update webvisitor.devices d set blocked = true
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

drop trigger if exists webvisitor_free_used on public.daily_free_usage;
create trigger webvisitor_free_used after insert or update of used_seconds on public.daily_free_usage
  for each row when (new.used_seconds > 0) execute function webvisitor.on_free_used();

revoke all on function public.web_visitor_config(), public.web_visitor_register_device(text, text) from public;
grant execute on function public.web_visitor_config() to anon, authenticated;
grant execute on function public.web_visitor_register_device(text, text) to authenticated;
revoke all on function webvisitor.on_free_used() from public, anon, authenticated;
