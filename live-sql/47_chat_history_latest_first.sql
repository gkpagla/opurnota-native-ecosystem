begin;
create or replace function public.admin_user_chat_history(
  p_user uuid default null, p_peer uuid default null,
  p_search text default '', p_role text default '', p_offset int default 0, p_term text default '', p_anchor uuid default null
) returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  selected_name text;
  peer_name text;
  items jsonb;
  page_offset int := greatest(0,p_offset);
begin
  perform admin_core.require('users.manage');
  if not coalesce(public.is_admin(), false) then
    raise exception 'Admin access required' using errcode='42501';
  end if;
  if p_user is null and p_term='' then
    select jsonb_agg(u) into items from (
      select p.id, p.nickname, p.role, p.avatar_url from public.profiles p
      left join (
        select uid, max(t) last_at from (
          select c.guest_id uid, max(m.created_at) t from chat.conversations c join chat.messages m on m.conversation_id=c.id group by c.guest_id
          union all
          select c.listener_id, max(m.created_at) from chat.conversations c join chat.messages m on m.conversation_id=c.id group by c.listener_id
          union all select sender_id, max(created_at) from call_chat.messages group by sender_id
          union all select recipient_id, max(created_at) from call_chat.messages group by recipient_id
        ) x group by uid
      ) l on l.uid=p.id
      where p.role in ('a','b') and (p_role='' or p.role=p_role)
        and (p_search='' or strpos(lower(p.nickname),lower(p_search))>0
             or strpos(p.id::text,lower(p_search))>0)
      order by l.last_at desc nulls last, p.nickname, p.id limit 51 offset greatest(0,p_offset)
    ) u;
    return jsonb_build_object('items',coalesce(items,'[]'::jsonb));
  end if;

  if p_user is not null then
    select nickname into selected_name from public.profiles where id=p_user and role in ('a','b');
    if not found then raise exception 'Unknown user'; end if;
    select nickname into peer_name from public.profiles where id=p_peer;
  end if;

  with history as (
    select c.guest_id as guest, c.listener_id as listener, case when c.guest_id=p_user then c.listener_id else c.guest_id end peer,
      m.id, m.sender_id, m.body, m.created_at, 'chat' as source
    from chat.conversations c join chat.messages m on m.conversation_id=c.id
    where (p_user is null or p_user in (c.guest_id,c.listener_id))
      and (p_term='' or strpos(lower(m.body),lower(p_term))>0)
    union all
    select least(sender_id,recipient_id), greatest(sender_id,recipient_id), case when sender_id=p_user then recipient_id else sender_id end,
      id,sender_id,body,created_at,'call'
    from call_chat.messages where (p_user is null or p_user in (sender_id,recipient_id))
      and (p_term='' or strpos(lower(body),lower(p_term))>0)
  ), ranked as (
    select h.*, count(*) over(partition by case when p_user is null then least(guest,listener) else peer end,
        case when p_user is null then greatest(guest,listener) end) as total,
      row_number() over(partition by case when p_user is null then least(guest,listener) else peer end,
        case when p_user is null then greatest(guest,listener) end order by created_at desc,id desc,source) as position_no
    from history h where p_peer is null or peer=p_peer
  ), offset_for_page as (
    select coalesce((select ((position_no-1)/50)*50 from ranked where id=p_anchor limit 1),page_offset) as value
  ), page as (
    select r.id,r.sender_id,r.source,r.created_at,r.total,r.peer,
      case
        when p_user is null then substring(r.body from greatest(1,strpos(lower(r.body),lower(p_term))-48)
          for char_length(p_term)+96)
        when p_peer is null then left(r.body,120)
        else r.body
      end body,
      p.nickname,p.role,p.avatar_url,r.guest,r.listener,g.nickname as guest_name,l.nickname as listener_name
    from ranked r join public.profiles p on p.id=r.peer
    join public.profiles g on g.id=r.guest
    join public.profiles l on l.id=r.listener
    where p_peer is not null or position_no=1
    order by r.created_at desc,r.id desc,r.source
    limit 51 offset (select value from offset_for_page)
  )
  select jsonb_agg(page order by created_at desc,id desc,source), (select value from offset_for_page) into items,page_offset from page;
  return jsonb_build_object('name',selected_name,'peer',peer_name,'page',page_offset/50,'items',coalesce(items,'[]'::jsonb));
end;
$$;
revoke all on function public.admin_user_chat_history(uuid,uuid,text,text,int,text,uuid) from public, anon;
grant execute on function public.admin_user_chat_history(uuid,uuid,text,text,int,text,uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
