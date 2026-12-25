-- Admin app: show when the user has seen the admin's messages. Adds seen_at (thread.user_seen_at) to each row.
-- Backward compatible (extra field only). No new table/column.
create or replace function public.admin_app_thread(p_user uuid, p_before timestamptz default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  perform admin_core.require('support.manage');
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc, x.id desc), '[]'::jsonb) into result from (
    select m.id, m.sender_id, m.kind, m.body, m.created_at, m.attachment_path, m.expires_at,
      case when m.sender_id is null then 'system' when m.sender_id = p_user then 'user' else 'admin' end as side,
      case when m.sender_id is not null and m.sender_id <> p_user then p.nickname end as admin_name,
      t.user_seen_at as seen_at
    from public.support_messages m
      left join public.profiles p on p.id = m.sender_id
      left join public.support_threads t on t.user_id = m.user_id
    where m.user_id = p_user and (m.expires_at is null or m.expires_at > now())
      and (p_before is null or m.created_at < p_before)
    order by m.created_at desc, m.id desc limit 50) x;
  return result;
end $$;
revoke all on function public.admin_app_thread(uuid, timestamptz) from public, anon;
grant execute on function public.admin_app_thread(uuid, timestamptz) to authenticated;
