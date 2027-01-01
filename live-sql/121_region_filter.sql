-- 121: Bangladesh / abroad filter for the admin pages "Users & Listeners" (Guest list) and "অতিথি".
-- Live bodies of admin_list_users and admin_web_guests copied on 2027-01-01, only the region part added. Permissions unchanged.
--  * admin_list_users: p_group may now end with "|bd" or "|out" (e.g. "a|bd"). By phone: 01..., 8801..., +8801... = Bangladesh; any other number = abroad. No phone (or visitor-...) = only under "সব".
--  * admin_web_guests: new 3rd argument p_region ('bd' / 'out' / null). By recorded country (info->>'country'); rows without country only under null. The 2-argument call still works (default null).
-- Rollback: 121_region_filter_rollback.sql
begin;

create or replace function webvisitor.region_ok(p_info jsonb, p_region text)
returns boolean language sql immutable set search_path = '' as $$
  select case coalesce(p_region, '')
    when 'bd' then coalesce(p_info->>'country', '') = 'BD'
    when 'out' then coalesce(p_info->>'country', '') not in ('', 'BD')
    else true end;
$$;

create or replace function public.admin_list_users(p_search text default ''::text, p_group text default ''::text, p_offset integer default 0)
 returns table(id uuid, nickname text, role text, is_verified boolean, created_at timestamp with time zone, balance integer, total_earned integer, total_spent integer, matching_count bigint)
 language plpgsql stable security definer set search_path to ''
as $function$
declare
  search_term text := lower(left(btrim(coalesce(p_search, '')), 100));
  login_mobile text := case
    when search_term ~ '^[+]?(88)?01[3-9][0-9]{8}$' then right(search_term, 11)
    when search_term ~ '^1[3-9][0-9]{8}$' then '0' || search_term
  end;
  grp text := split_part(coalesce(p_group, ''), '|', 1);
  reg text := nullif(split_part(coalesce(p_group, ''), '|', 2), '');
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
      and (reg is null or (coalesce(p.phone, '') <> '' and p.phone not like 'visitor-%' and
        ((p.phone ~ '^(\+?88)?01[0-9]{9}$' or p.phone ~ '^\+?880') = (reg = 'bd'))))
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

drop function public.admin_web_guests(date, integer);
create or replace function public.admin_web_guests(p_day date default null::date, p_offset integer default 0, p_region text default null)
 returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
declare
  actor uuid := admin_core.require('users.read');
  d date := coalesce(p_day, (now() at time zone 'Asia/Dhaka')::date);
  rg text := nullif(p_region, '');
  result jsonb;
begin
  with v as (
    select p.id as user_id, dv.browser_id, dv.fp, dv.ip, dv.info, coalesce(dv.claimed, false) as claimed, coalesce(dv.blocked, false) as blocked,
      dv.block_reason, dv.blocked_by, coalesce(dv.ends, '[]'::jsonb) as ends, p.created_at as joined_at, (dv.user_id is null) as no_device
    from public.profiles p left join webvisitor.devices dv on dv.user_id = p.id and dv.day = d
    where p.phone like 'visitor-%'
      and p.created_at >= (d::timestamp at time zone 'Asia/Dhaka') and p.created_at < ((d + 1)::timestamp at time zone 'Asia/Dhaka')
      and webvisitor.region_ok(dv.info, rg)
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
    where t.day = d and t.user_id is null and webvisitor.region_ok(t.info, rg)
    union all
    select t.at, t.media, t.reason, null, t.ip, t.browser_id, t.fp, t.info, true, t.reason, null::jsonb
    from webvisitor.tap_fails t where t.day = d and webvisitor.region_ok(t.info, rg)
  )
  select jsonb_build_object(
    'day', d,
    'visitors', (select count(*) from full_rows),
    'taps', (select count(*) from loose) + (select count(*) from full_rows where tap is null) + (select count(*) from webvisitor.taps t where t.day = d and t.user_id is not null and webvisitor.region_ok(t.info, rg)),
    'tap_fails', (select count(*) from loose where shown not in ('call', 'pending')),
    'tap_rows', case when coalesce(p_offset, 0) > 0 then '[]'::jsonb else coalesce((select jsonb_agg(jsonb_build_object(
        'at', x.at, 'media', x.media, 'outcome', x.shown, 'ms', x.ms, 'legacy', x.legacy,
        'reason', case when x.shown in ('mic_missing', 'mic_timeout') then x.shown else 'mic_refused' end,
        'ip', x.ip, 'browser_id', x.browser_id, 'fp', x.fp, 'info', x.info, 'visit', x.visit) order by x.at desc)
      from (select * from loose order by at desc limit 150) x), '[]'::jsonb) end,
    'visits', (select count(*) from webvisitor.visits vv where vv.day = d and webvisitor.region_ok(vv.info, rg)),
    'visit_known', (select count(*) from webvisitor.visits vv where vv.day = d and vv.seconds is not null and webvisitor.region_ok(vv.info, rg)),
    'visit_avg', (select round(avg(vv.seconds))::int from webvisitor.visits vv where vv.day = d and vv.seconds is not null and webvisitor.region_ok(vv.info, rg)),
    'visit_rows', case when coalesce(p_offset, 0) > 0 then '[]'::jsonb else coalesce((select jsonb_agg(jsonb_build_object(
        'at', y.at, 'seconds', y.seconds, 'steps', y.steps, 'last', y.last_step, 'ip', y.ip, 'browser_id', y.browser_id, 'info', y.info) order by y.at desc)
      from (select * from webvisitor.visits vv where vv.day = d and webvisitor.region_ok(vv.info, rg) and not exists (select 1 from webvisitor.taps tt where tt.visit_id = vv.id) order by vv.at desc limit 150) y), '[]'::jsonb) end,
    'opens', case when rg is null then coalesce((select t.opens from webvisitor.open_totals t where t.day = d), 0) else (select count(*) from webvisitor.visits vv where vv.day = d and webvisitor.region_ok(vv.info, rg)) end,
    'unique_opens', case when rg is null then (select count(*) from webvisitor.opens o where o.day = d) else (select count(distinct vv.browser_id) from webvisitor.visits vv where vv.day = d and webvisitor.region_ok(vv.info, rg)) end,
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
$function$;

revoke all on function public.admin_web_guests(date, integer, text) from public, anon;
grant execute on function public.admin_web_guests(date, integer, text) to authenticated;
revoke all on function webvisitor.region_ok(jsonb, text) from public, anon, authenticated;
commit;
