-- 96: Live Monitoring session stats (read-only RPCs). Dhaka days. Safe to run twice.
-- Rollback: 96_session_stats_rollback.sql
create or replace function support_private.sm_base(p_from timestamptz, p_to timestamptz)
returns table(sid text, kind text, at timestamptz, guest_id uuid, listener_id uuid, seconds int, free_seconds int,
  guest_paisa bigint, listener_paisa bigint, platform_paisa bigint, booked boolean)
language sql stable security definer set search_path = '' as $f$
  with d as (
    select x.*, extract(epoch from (x.closed_at - x.media_at))::int wall
    from public.cash_dispatches x
    where x.media_at is not null and x.closed_at is not null
      and (p_from is null or x.media_at >= p_from) and (p_to is null or x.media_at < p_to)
  ), l as (
    select s.source,
      coalesce(-sum(s.paisa) filter (where s.kind = 'charge'), 0) - coalesce(sum(s.paisa) filter (where s.kind = 'refund'), 0) guest,
      coalesce(sum(s.paisa) filter (where s.kind = 'earning'), 0) lis,
      coalesce(sum(s.paisa) filter (where s.kind = 'platform'), 0) plat
    from public.cash_ledger s where s.source in (select id from d) group by s.source
  ), c as (
    select d.*, case when coalesce(d.free_seconds, 0) > 0 then least(d.wall, coalesce(d.paid_seconds, 0) + d.free_seconds)
      else coalesce(d.paid_seconds, 0) end conn from d
  )
  select c.id::text,
    case when c.fs_session_id is not null then 'friendly' when c.media = 'video' then 'video' else 'audio' end,
    c.media_at, c.caller_id, c.listener_id, c.conn, greatest(0, c.conn - coalesce(c.paid_seconds, 0)),
    coalesce(l.guest, 0), coalesce(l.lis, 0), coalesce(l.plat, 0), false
  from c left join l on l.source = c.id
  union all
  select b.id::text, case when b.media = 'video' then 'video' else 'audio' end, b.starts_at, b.guest_id, b.listener_id,
    (b.connected_ms / 1000)::int, 0,
    coalesce(m.guest, 0), coalesce(m.lis, 0), coalesce(m.guest, 0) - coalesce(m.lis, 0), true
  from booking.bookings b
  left join lateral (
    select coalesce(sum(bl.amount_paisa) filter (where bl.kind = 'reserve'), 0) - coalesce(sum(bl.amount_paisa) filter (where bl.kind = 'refund'), 0) guest,
           coalesce(sum(bl.amount_paisa) filter (where bl.kind = 'listener_earning'), 0) lis
    from public.booking_ledger bl where bl.booking_id = b.id) m on true
  where b.connected_ms > 0 and (p_from is null or b.starts_at >= p_from) and (p_to is null or b.starts_at < p_to);
$f$;

create or replace function support_private.sm_bonus(p_from timestamptz, p_to timestamptz)
returns table(at timestamptz, user_id uuid, kind text, paisa bigint)
language sql stable security definer set search_path = '' as $f$
  select r.created_at, r.referrer_id, 'refer', (r.paisa - coalesce(r.reversed_paisa, 0))::bigint from refer.bonus r
   where (p_from is null or r.created_at >= p_from) and (p_to is null or r.created_at < p_to)
  union all
  select g.created_at, g.listener_id, 'task', g.amount_paisa::bigint from growth.reward_ledger g
   where g.reversed_at is null and (p_from is null or g.created_at >= p_from) and (p_to is null or g.created_at < p_to);
$f$;

create or replace function support_private.sm_range(p_from date, p_to date, out f timestamptz, out t timestamptz)
language sql immutable set search_path = '' as $f$
  select case when p_from is null then null else (p_from::timestamp at time zone 'Asia/Dhaka') end,
         case when p_to is null then null else ((p_to + 1)::timestamp at time zone 'Asia/Dhaka') end;
$f$;

create or replace function public.admin_session_stats(p_from date default null, p_to date default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $f$
declare r record; res jsonb; f timestamptz; t timestamptz;
begin
  perform admin_core.require('users.read');
  select * into f, t from support_private.sm_range(p_from, p_to);
  select jsonb_build_object(
    'audio', jsonb_build_object('seconds', coalesce(sum(seconds) filter (where kind = 'audio'), 0), 'sessions', count(*) filter (where kind = 'audio'),
      'free_seconds', coalesce(sum(free_seconds) filter (where kind = 'audio'), 0), 'guest_paisa', coalesce(sum(guest_paisa) filter (where kind = 'audio'), 0),
      'listener_paisa', coalesce(sum(listener_paisa) filter (where kind = 'audio'), 0), 'platform_paisa', coalesce(sum(platform_paisa) filter (where kind = 'audio'), 0)),
    'video', jsonb_build_object('seconds', coalesce(sum(seconds) filter (where kind = 'video'), 0), 'sessions', count(*) filter (where kind = 'video'),
      'free_seconds', coalesce(sum(free_seconds) filter (where kind = 'video'), 0), 'guest_paisa', coalesce(sum(guest_paisa) filter (where kind = 'video'), 0),
      'listener_paisa', coalesce(sum(listener_paisa) filter (where kind = 'video'), 0), 'platform_paisa', coalesce(sum(platform_paisa) filter (where kind = 'video'), 0)),
    'friendly', jsonb_build_object('seconds', coalesce(sum(seconds) filter (where kind = 'friendly'), 0), 'sessions', count(*) filter (where kind = 'friendly'),
      'free_seconds', 0, 'guest_paisa', coalesce(sum(guest_paisa) filter (where kind = 'friendly'), 0),
      'listener_paisa', coalesce(sum(listener_paisa) filter (where kind = 'friendly'), 0), 'platform_paisa', coalesce(sum(platform_paisa) filter (where kind = 'friendly'), 0)),
    'free', jsonb_build_object('seconds', coalesce(sum(free_seconds), 0), 'sessions', count(*) filter (where free_seconds > 0),
      'guests', count(distinct guest_id) filter (where free_seconds > 0), 'listener_paisa', coalesce(sum(listener_paisa) filter (where free_seconds > 0), 0),
      'platform_paisa', coalesce(sum(platform_paisa) filter (where free_seconds > 0), 0))
  ) into res from support_private.sm_base(f, t);
  return res || jsonb_build_object('bonus', (select jsonb_build_object('paisa', coalesce(sum(paisa), 0), 'count', count(*),
    'refer_paisa', coalesce(sum(paisa) filter (where kind = 'refer'), 0), 'task_paisa', coalesce(sum(paisa) filter (where kind = 'task'), 0))
    from support_private.sm_bonus(f, t)));
end $f$;

create or replace function public.admin_session_list(p_kind text, p_from date default null, p_to date default null,
  p_limit int default 20, p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path = '' as $f$
declare f timestamptz; t timestamptz; lim int := least(greatest(coalesce(p_limit, 20), 1), 50); off int := greatest(coalesce(p_offset, 0), 0); res jsonb;
begin
  perform admin_core.require('users.read');
  if p_kind not in ('audio', 'video', 'friendly', 'free', 'bonus') then raise exception 'Unknown kind'; end if;
  select * into f, t from support_private.sm_range(p_from, p_to);
  if p_kind = 'bonus' then
    select jsonb_build_object('total', (select count(*) from support_private.sm_bonus(f, t)),
      'rows', coalesce(jsonb_agg(jsonb_build_object('at', x.at, 'guest_name', p.nickname, 'type', x.kind, 'platform_paisa', null, 'paisa', x.paisa) order by x.at desc), '[]'::jsonb)) into res
    from (select * from support_private.sm_bonus(f, t) order by at desc limit lim offset off) x left join public.profiles p on p.id = x.user_id;
  else
    select jsonb_build_object('total', (select count(*) from support_private.sm_base(f, t) b where (p_kind = 'free' and b.free_seconds > 0) or b.kind = p_kind),
      'rows', coalesce(jsonb_agg(jsonb_build_object('at', x.at, 'guest_id', x.guest_id, 'guest_name', g.nickname, 'listener_id', x.listener_id, 'listener_name', l.nickname,
        'kind', x.kind, 'seconds', x.seconds, 'free_seconds', x.free_seconds, 'guest_paisa', x.guest_paisa, 'listener_paisa', x.listener_paisa,
        'platform_paisa', x.platform_paisa, 'booked', x.booked) order by x.at desc), '[]'::jsonb)) into res
    from (select * from support_private.sm_base(f, t) b where (p_kind = 'free' and b.free_seconds > 0) or b.kind = p_kind order by b.at desc limit lim offset off) x
    left join public.profiles g on g.id = x.guest_id left join public.profiles l on l.id = x.listener_id;
  end if;
  return res;
end $f$;

revoke all on function support_private.sm_base(timestamptz, timestamptz), support_private.sm_bonus(timestamptz, timestamptz), support_private.sm_range(date, date) from public, anon, authenticated;
revoke all on function public.admin_session_stats(date, date), public.admin_session_list(text, date, date, int, int) from public, anon;
grant execute on function public.admin_session_stats(date, date), public.admin_session_list(text, date, date, int, int) to authenticated;
