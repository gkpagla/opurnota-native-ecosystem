alter table public.support_threads add column admin_resolved_at timestamptz;

create function public.admin_support_inbox(p_search text, p_role text, p_status text, p_kind text, p_offset integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  perform admin_core.require('users.read');
  with threads as (
    select t.user_id, t.nickname, p.role, latest.body, latest.kind, latest.created_at,
      case when latest.sender_id = t.user_id then 'user' when latest.sender_id is null then 'system' else 'admin' end as sender,
      unread.total as unread,
      coalesce(t.admin_resolved_at >= latest.created_at, false) as resolved,
      coalesce(t.admin_incoming_at > coalesce(reply.created_at, '-infinity'::timestamptz), false) as awaiting
    from public.support_threads t
    join public.profiles p on p.id = t.user_id
    cross join lateral (
      select m.body, m.kind, m.created_at, m.sender_id
      from public.support_messages m where m.user_id = t.user_id
      order by m.created_at desc, m.id desc limit 1
    ) latest
    left join lateral (
      select m.created_at from public.support_messages m
      where m.user_id = t.user_id and m.sender_id is not null and m.sender_id <> t.user_id
      order by m.created_at desc, m.id desc limit 1
    ) reply on true
    cross join lateral (
      select count(*) as total from public.support_messages m
      where m.user_id = t.user_id and (m.sender_id is null or m.sender_id = t.user_id)
        and m.created_at > coalesce(t.admin_seen_at, '-infinity'::timestamptz)
    ) unread
    where (p_role = '' or p.role::text = p_role)
      and (p_search = '' or strpos(lower(t.nickname), lower(p_search)) > 0 or strpos(p.phone, p_search) > 0)
      and (p_kind = '' or latest.kind = p_kind)
  ), page as (
    select * from threads where p_status = ''
      or (p_status = 'unread' and unread > 0)
      or (p_status = 'awaiting' and awaiting and not resolved)
      or (p_status = 'resolved' and resolved)
    order by created_at desc, user_id limit 51 offset greatest(p_offset, 0)
  )
  select coalesce(jsonb_agg(to_jsonb(page) order by created_at desc, user_id), '[]'::jsonb)
    into result from page;
  return result;
end;
$$;

create function public.admin_support_resolve(p_user uuid, p_message uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform admin_core.require('users.manage');
  update public.support_threads t set admin_resolved_at = greatest(t.admin_resolved_at, m.created_at)
  from public.support_messages m where t.user_id = p_user and m.user_id = p_user and m.id = p_message;
end;
$$;
revoke all on function public.admin_support_inbox(text,text,text,text,integer), public.admin_support_resolve(uuid,uuid) from public, anon;
grant execute on function public.admin_support_inbox(text,text,text,text,integer), public.admin_support_resolve(uuid,uuid) to authenticated;
