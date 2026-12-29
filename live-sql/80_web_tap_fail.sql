-- 80_web_tap_fail.sql — a call tap that fails BEFORE any account exists (Facebook browser: no microphone, refused, or the box was never answered)
-- is now recorded, and the admin page "ওয়েব গেস্ট" counts and lists it. Paste in the LIVE Supabase SQL Editor AFTER 79. Safe to run twice.
-- Rollback: 80_web_tap_fail_rollback.sql.
--  * web_visitor_tap_fail(browser, fp, media, reason, info): public (no sign-in), one row per failed tap. Hard limits: only audio/video and three fixed reasons are accepted,
--    short text only, at most 5 rows per browser per day, at most 3000 rows per day in total; any other input is ignored without an error.
--  * admin_web_guests also returns tap_fails (count) and tap_rows (latest 30) for the day.
begin;

create table if not exists webvisitor.tap_fails (
  id bigserial primary key,
  at timestamptz not null default now(),
  day date not null,
  browser_id text not null,
  fp text,
  ip text,
  media text not null,
  reason text not null,
  info jsonb
);
create index if not exists tap_fails_day_idx on webvisitor.tap_fails (day, browser_id);
revoke all on webvisitor.tap_fails from public, anon, authenticated;
revoke all on sequence webvisitor.tap_fails_id_seq from public, anon, authenticated;

create or replace function public.web_visitor_tap_fail(p_browser text, p_fp text, p_media text, p_reason text, p_info jsonb default null)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'Asia/Dhaka')::date;
  b text := nullif(left(btrim(coalesce(p_browser, '')), 80), '');
  f text := nullif(left(btrim(coalesce(p_fp, '')), 80), '');
  m text := case when p_media in ('audio', 'video') then p_media end;
  r text := case when p_reason in ('mic_missing', 'mic_refused', 'mic_timeout') then p_reason end;
  hdr jsonb := '{}'::jsonb;
  ip text;
  info jsonb := null;
begin
  if b is null or m is null or r is null then return; end if;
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
      'mobile', case when p_info->>'mobile' in ('true', 'false') then (p_info->>'mobile')::boolean end));
    if info = '{}'::jsonb then info := null; end if;
  end if;
  if (select count(*) from webvisitor.tap_fails where day = today) >= 3000 then return; end if;
  if (select count(*) from webvisitor.tap_fails where day = today and browser_id = b) >= 5 then return; end if;
  begin hdr := coalesce(nullif(current_setting('request.headers', true), '')::jsonb, '{}'::jsonb);
  exception when others then hdr := '{}'::jsonb; end;
  ip := coalesce(nullif(btrim(hdr->>'cf-connecting-ip'), ''), nullif(btrim(split_part(coalesce(hdr->>'x-forwarded-for', ''), ',', 1)), ''));
  if ip like '%:%' then ip := coalesce((regexp_match(lower(ip), '^([0-9a-f]{1,4}:[0-9a-f]{1,4}:[0-9a-f]{1,4}:[0-9a-f]{1,4})'))[1], ip); end if;
  insert into webvisitor.tap_fails(day, browser_id, fp, ip, media, reason, info) values (today, b, f, left(ip, 60), m, r, info);
exception when others then
  null;
end;
$$;
revoke all on function public.web_visitor_tap_fail(text, text, text, text, jsonb) from public;
grant execute on function public.web_visitor_tap_fail(text, text, text, text, jsonb) to anon, authenticated;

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
    'tap_fails', (select count(*) from webvisitor.tap_fails t where t.day = d),
    'tap_rows', coalesce((select jsonb_agg(jsonb_build_object('at', x.at, 'media', x.media, 'reason', x.reason, 'ip', x.ip, 'browser_id', x.browser_id, 'fp', x.fp, 'info', x.info) order by x.at desc)
      from (select * from webvisitor.tap_fails t where t.day = d order by t.at desc limit 30) x), '[]'::jsonb),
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


revoke all on function public.admin_web_guests(date, integer) from public, anon;
grant execute on function public.admin_web_guests(date, integer) to authenticated;
commit;
