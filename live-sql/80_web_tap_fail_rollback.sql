-- Rollback of 80: admin_web_guests back to its 79 version, the public tap function removed (the table webvisitor.tap_fails and its rows are kept).
begin;
drop function if exists public.web_visitor_tap_fail(text, text, text, text, jsonb);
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


revoke all on function public.admin_web_guests(date, integer) from public, anon;
grant execute on function public.admin_web_guests(date, integer) to authenticated;
commit;
