-- Chat opens directly (GK 2026-12-16): no request / accept step. Message goes straight to the other side.
-- Charges are unchanged (Guest per message, Listener free count then per message).
create or replace function public.chat_knock(p_user uuid) returns uuid
language plpgsql security definer set search_path to '' as $$
declare
  me public.profiles%rowtype := chat_private.member();
  other public.profiles%rowtype;
  s chat.settings := chat_private.settings();
  c chat.conversations%rowtype;
  g uuid; l uuid;
begin
  select * into other from public.profiles where id = p_user;
  if not found or other.role not in ('a', 'b') or other.role = me.role or support_private.is_blocked(other.id) then
    raise exception 'chat_user_not_found' using errcode = '22023';
  end if;
  if chat_private.suspended_until(me.id) is not null then
    raise exception 'chat_suspended' using errcode = '42501';
  end if;
  if chat_private.pair_blocked(me.id, other.id) then
    raise exception 'chat_blocked' using errcode = '42501';
  end if;
  g := case when me.role = 'a' then me.id else other.id end;
  l := case when me.role = 'b' then me.id else other.id end;
  if me.role = 'a' and chat_private.balance(me.id) < s.guest_price_paisa then
    raise exception 'chat_low_balance' using errcode = '22023';
  end if;
  select * into c from chat.conversations where guest_id = g and listener_id = l for update;
  if not found then
    insert into chat.conversations(guest_id, listener_id, requested_by, requested_at, status, responded_at)
      values (g, l, me.id, chat_private.now(), 'active', chat_private.now()) returning * into c;
  elsif c.status <> 'active' then
    -- No request/accept step: the chat opens straight away, for both sides.
    update chat.conversations set status = 'active', responded_at = chat_private.now(), closed_by = null where id = c.id;
  end if;
  return c.id;
end;
$$;

-- Old pending requests become normal open chats.
update chat.conversations set status = 'active', responded_at = coalesce(responded_at, now()) where status = 'requested';
