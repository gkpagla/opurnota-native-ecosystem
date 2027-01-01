begin;
CREATE OR REPLACE FUNCTION public.admin_session_list(p_kind text, p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date, p_limit integer DEFAULT 20, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  if p_kind = 'friendly' and off = 0 then
    res := res || jsonb_build_object('packages', (
      select coalesce(jsonb_agg(to_jsonb(p) order by p.name, p.id), '[]'::jsonb)
      from (
        select d.fs_session_id as id,
          coalesce(s.name, max(nullif(d.fs_name, '')), 'Session Package') as name,
          count(*) as sessions,
          coalesce(sum(case when coalesce(d.free_seconds, 0) > 0 then
            least(extract(epoch from (d.closed_at - d.media_at))::int, coalesce(d.paid_seconds, 0) + d.free_seconds)
            else coalesce(d.paid_seconds, 0) end), 0) as seconds
        from public.cash_dispatches d
        left join support_private.fs_sessions s on s.id = d.fs_session_id
        where d.fs_session_id is not null and d.media_at is not null and d.closed_at is not null
          and (f is null or d.media_at >= f) and (t is null or d.media_at < t)
        group by d.fs_session_id, s.name
      ) p
    ));
  end if;
  return res;
end $function$;
commit;
