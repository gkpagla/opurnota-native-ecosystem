-- Guest "online" for Listener home (chat): guest app pings every ~15 s while open, and clears on logout.
-- Online = pinged within the last 40 seconds. Additive only.
create table if not exists chat.guest_seen (user_id uuid primary key references public.profiles(id) on delete cascade, seen_at timestamptz not null);
alter table chat.guest_seen enable row level security;

create or replace function public.chat_guest_ping() returns void
language plpgsql security definer set search_path to '' as $$
declare me public.profiles%rowtype := chat_private.member();
begin
  if me.role <> 'a' then return; end if;
  insert into chat.guest_seen(user_id, seen_at) values (me.id, now())
    on conflict (user_id) do update set seen_at = now();
end $$;

create or replace function public.chat_guest_offline() returns void
language plpgsql security definer set search_path to '' as $$
declare me public.profiles%rowtype := chat_private.member();
begin
  delete from chat.guest_seen where user_id = me.id;
end $$;

revoke all on function public.chat_guest_ping(), public.chat_guest_offline() from public, anon;
grant execute on function public.chat_guest_ping(), public.chat_guest_offline() to authenticated;

create or replace function public.chat_contacts()
returns table(user_id uuid, nickname text, avatar_url text, online boolean, conversation_id uuid, status text)
language plpgsql stable security definer set search_path to '' as $$
declare
  me public.profiles%rowtype := chat_private.member();
begin
  if me.role = 'a' then
    return query
      select l.id, l.nickname, l.avatar_url, true, c.id, c.status
      from public.online_listeners_by_media() l
      left join chat.conversations c on c.guest_id = me.id and c.listener_id = l.id
      where not chat_private.pair_blocked(me.id, l.id);
  else
    return query
      with past as (
        select d.caller_id as gid, max(d.expires_at) as at from public.cash_dispatches d
          where d.listener_id = me.id and d.expires_at > now() - interval '90 days' group by d.caller_id
        union all
        select c.guest_id, coalesce(c.last_message_at, c.created_at) from chat.conversations c where c.listener_id = me.id
        union all
        select s.user_id, s.seen_at from chat.guest_seen s where s.seen_at > now() - interval '40 seconds'
      ), guests as (select gid, max(at) as at from past group by gid)
      select p.id, p.nickname, p.avatar_url,
             exists (select 1 from chat.guest_seen s where s.user_id = p.id and s.seen_at > now() - interval '40 seconds'),
             c.id, c.status
      from guests g join public.profiles p on p.id = g.gid and p.role = 'a'
      left join chat.conversations c on c.guest_id = p.id and c.listener_id = me.id
      where not chat_private.pair_blocked(me.id, p.id) and not support_private.is_blocked(p.id)
      order by 4 desc, g.at desc limit 100;
  end if;
end $$;
