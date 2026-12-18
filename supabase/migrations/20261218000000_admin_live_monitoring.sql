-- Read-only admin monitoring. Existing permissions and session/presence rules remain authoritative.
create or replace function public.admin_live_monitoring() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  perform admin_core.require('users.read');
  with online as (
    select p.id, p.nickname, p.role
    from public.profiles p
    left join public.presence s on s.user_id = p.id
    where (p.role = 'a' and native_push.presence_online(p.id))
       or (p.role = 'b' and s.is_online and support_private.presence_reachable(p.id, s.last_seen))
  ), active as (
    select 'call:' || d.call_id::text as id, d.caller_id as guest_id,
      d.listener_id, d.media, d.media_at as started_at
    from public.cash_dispatches d join public.calls c on c.id = d.call_id
    where d.state = 'connected' and c.ended_at is null and d.media_at is not null
      and d.caller_seen_at is not null and d.listener_seen_at is not null
      and least(d.caller_seen_at, d.listener_seen_at) > now() - interval '15 seconds'
    union all
    select 'booking:' || b.id::text, b.guest_id, b.listener_id, b.media,
      greatest(b.guest_joined_at, b.listener_joined_at, b.starts_at)
    from booking.bookings b
    where b.status = 'active' and b.guest_joined_at is not null and b.listener_joined_at is not null
      and b.connected_ms > 0 and b.ends_at > now()
      and b.guest_seen_at is not null and b.listener_seen_at is not null
      and least(b.guest_seen_at, b.listener_seen_at) > now() - interval '30 seconds'
  )
  select jsonb_build_object(
    'server_now', now(),
    'users', coalesce((select jsonb_agg(to_jsonb(o) order by o.nickname, o.id) from online o), '[]'::jsonb),
    'sessions', coalesce((select jsonb_agg(jsonb_build_object(
      'id', a.id, 'guest_id', a.guest_id, 'guest_name', g.nickname,
      'listener_id', a.listener_id, 'listener_name', l.nickname,
      'media', a.media, 'started_at', a.started_at) order by a.started_at desc)
      from active a join public.profiles g on g.id = a.guest_id
      join public.profiles l on l.id = a.listener_id), '[]'::jsonb)
  ) into result;
  return result;
end;
$$;
revoke all on function public.admin_live_monitoring() from public, anon;
grant execute on function public.admin_live_monitoring() to authenticated;
