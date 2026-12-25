begin;
create or replace function public.admin_user_chat_history(
  p_user uuid default null, p_peer uuid default null,
  p_search text default '', p_role text default '', p_offset int default 0
) returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  selected_name text;
  peer_name text;
  items jsonb;
begin
  perform admin_core.require('users.manage');
  if not coalesce(public.is_admin(), false) then
    raise exception 'Admin access required' using errcode='42501';
  end if;
  if p_user is null then
    select jsonb_agg(u) into items from (
      select id, nickname, role, avatar_url from public.profiles
      where role in ('a','b') and (p_role='' or role=p_role)
        and (p_search='' or strpos(lower(nickname),lower(p_search))>0
             or strpos(id::text,lower(p_search))>0)
      order by nickname,id limit 51 offset greatest(0,p_offset)
    ) u;
    return jsonb_build_object('items',coalesce(items,'[]'::jsonb));
  end if;

  select nickname into selected_name from public.profiles
    where id=p_user and role in ('a','b');
  if not found then raise exception 'Unknown user'; end if;
  select nickname into peer_name from public.profiles where id=p_peer;

  with history as (
    select case when c.guest_id=p_user then c.listener_id else c.guest_id end peer,
      m.id, m.sender_id, m.body, m.created_at, 'chat' as source
    from chat.conversations c join chat.messages m on m.conversation_id=c.id
    where p_user in (c.guest_id,c.listener_id)
    union all
    select case when sender_id=p_user then recipient_id else sender_id end,
      id,sender_id,body,created_at,'call'
    from call_chat.messages where p_user in (sender_id,recipient_id)
  ), ranked as (
    select h.*, count(*) over(partition by peer) as total,
      row_number() over(partition by peer order by created_at desc,id desc,source) as position_no
    from history h where p_peer is null or peer=p_peer
  ), page as (
    select r.id,r.sender_id,r.source,r.created_at,r.total,r.peer,
      case when p_peer is null then left(r.body,120) else r.body end body,
      p.nickname,p.role,p.avatar_url
    from ranked r join public.profiles p on p.id=r.peer
    where p_peer is not null or position_no=1
    order by r.created_at desc,r.id desc,r.source
    limit 51 offset greatest(0,p_offset)
  )
  select jsonb_agg(page order by created_at desc,id desc,source) into items from page;
  return jsonb_build_object('name',selected_name,'peer',peer_name,'items',coalesce(items,'[]'::jsonb));
end;
$$;
revoke all on function public.admin_user_chat_history(uuid,uuid,text,text,int) from public, anon;
grant execute on function public.admin_user_chat_history(uuid,uuid,text,text,int) to authenticated;
notify pgrst, 'reload schema';
commit;
