-- 98: Busy hours chart (read-only). Dhaka hours. Minutes of a session are split over the hours it spans;
-- session count and taka belong to the hour the session started. Safe to run twice. Needs SQL 96.
-- Rollback: 98_busy_hours_rollback.sql
create or replace function public.admin_busy_hours(p_from date default null, p_to date default null, p_kind text default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $f$
declare f timestamptz; t timestamptz; today date := (now() at time zone 'Asia/Dhaka')::date; res jsonb;
begin
  perform admin_core.require('users.read');
  if p_kind is not null and p_kind not in ('all', 'audio', 'video', 'friendly') then raise exception 'Unknown kind'; end if;
  select * into f, t from support_private.sm_range(p_from, p_to);
  with rws as materialized (
    select b.at, b.seconds, b.guest_paisa from support_private.sm_base(f, t) b
    where p_kind is null or p_kind = 'all' or b.kind = p_kind
  ), split as (
    select extract(hour from g)::int h, sum(extract(epoch from least(r.lt_end, g + interval '1 hour') - greatest(r.lt, g)))::numeric secs
    from (select (at at time zone 'Asia/Dhaka') lt, (at at time zone 'Asia/Dhaka') + make_interval(secs => seconds) lt_end from rws where seconds > 0) r,
    lateral generate_series(date_trunc('hour', r.lt), r.lt_end - interval '1 microsecond', interval '1 hour') g
    group by 1
  ), starts as (
    select extract(hour from at at time zone 'Asia/Dhaka')::int h, count(*) n, sum(guest_paisa) paisa from rws group by 1
  ), span as (
    select coalesce(p_from, (select min((at at time zone 'Asia/Dhaka')::date) from rws), today) d_from, least(coalesce(p_to, today), today) d_to
  )
  select jsonb_build_object('from', span.d_from, 'to', span.d_to, 'days', greatest(1, span.d_to - span.d_from + 1),
    'hours', (select jsonb_agg(jsonb_build_object('h', h, 'seconds', coalesce(sp.secs, 0)::float8, 'sessions', coalesce(st.n, 0), 'guest_paisa', coalesce(st.paisa, 0)) order by h)
      from generate_series(0, 23) h left join split sp using (h) left join starts st using (h)))
  into res from span;
  return res;
end $f$;
revoke all on function public.admin_busy_hours(date, date, text) from public, anon;
grant execute on function public.admin_busy_hours(date, date, text) to authenticated;
