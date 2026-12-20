alter table public.support_messages add column expires_at timestamptz;

create policy support_messages_expiry on public.support_messages
as restrictive for select to authenticated
using (expires_at is null or expires_at > statement_timestamp());

create function public.admin_send_temporary_payment_message(p_user_id uuid,p_body text,p_minutes integer)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := admin_core.require('users.manage');
  message_body text := btrim(p_body);
  sent_at timestamptz;
begin
  if p_minutes is null or p_minutes not in (1,2,5)
     or message_body is null or length(message_body) not between 1 and 1000 then
    raise exception 'Invalid temporary payment message' using errcode='22023';
  end if;

  perform 1 from public.profiles where id=p_user_id and role='a' for share;
  if not found then raise exception 'Guest required' using errcode='22023'; end if;

  insert into public.support_threads(user_id,nickname)
    select id,nickname from public.profiles where id=p_user_id
    on conflict (user_id) do nothing;
  perform 1 from public.support_threads where user_id=p_user_id for update;
  if not found then raise exception 'User not found'; end if;

  sent_at := clock_timestamp();
  insert into public.support_messages(user_id,sender_id,kind,body,created_at,expires_at)
    values(p_user_id,actor,'message',message_body,sent_at,sent_at+make_interval(mins=>p_minutes));
  update public.support_threads
    set last_message_at=greatest(last_message_at,sent_at)
    where user_id=p_user_id;
end;
$$;

revoke all on function public.admin_send_temporary_payment_message(uuid,text,integer) from public, anon;
grant execute on function public.admin_send_temporary_payment_message(uuid,text,integer) to authenticated;

-- Payment details are visible only in the conversation, never in inbox previews.
create or replace function public.admin_support_inbox(p_search text, p_role text, p_status text, p_kind text, p_offset integer)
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
