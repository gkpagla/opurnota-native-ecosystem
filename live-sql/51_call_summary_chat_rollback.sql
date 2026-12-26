-- Rollback of 51_call_summary_chat.sql: stops new summaries and restores the three admin functions to the 26 Dec live bodies.
-- Messages already sent stay in the chats (delete with: delete from public.support_messages where source_key like 'call\_summary:%';).
drop trigger if exists call_summary_dispatch on public.cash_dispatches;
drop trigger if exists call_summary_booking on booking.settlements;
drop function if exists support_private.call_summary_dispatch();
drop function if exists support_private.call_summary_booking();
drop function if exists support_private.call_summary_send(uuid, text, text);
drop function if exists support_private.call_summary_taka(bigint);

create or replace function admin_push.on_support_message() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.sender_id is null or new.sender_id = new.user_id then
    perform admin_push.send('support.manage', 'admin_support', new.user_id::text, 'নতুন মেসেজ',
      coalesce((select nickname from public.profiles where id = new.user_id), 'ব্যবহারকারী'));
  end if;
  return new;
exception when others then return new;
end $$;

create or replace function support_private.track_support_unread() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.support_threads t set
    admin_incoming_at = greatest(t.admin_incoming_at, case when new.sender_id is null or new.sender_id = new.user_id then new.created_at end),
    user_incoming_at = greatest(t.user_incoming_at, case when new.sender_id is distinct from new.user_id then new.created_at end)
  where t.user_id = new.user_id;
  return new;
end;
$$;

create or replace function public.admin_support_inbox(p_search text, p_role text, p_status text, p_kind text, p_offset integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  perform admin_core.require('support.manage');
  with threads as (
    select t.user_id, t.nickname, p.role, latest.body, latest.kind, latest.created_at,
      case when latest.sender_id = t.user_id then 'user' when latest.sender_id is null then 'system' else 'admin' end as sender,
      unread.total as unread,
      coalesce(t.admin_resolved_at >= latest.created_at, false) as resolved,
      coalesce(t.admin_incoming_at > coalesce(reply.created_at, '-infinity'::timestamptz), false) as awaiting
    from public.support_threads t
    join public.profiles p on p.id = t.user_id
    cross join lateral (
      select case when m.expires_at is not null then 'অস্থায়ী পেমেন্ট তথ্য' else m.body end as body,
        m.kind, m.created_at, m.sender_id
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
