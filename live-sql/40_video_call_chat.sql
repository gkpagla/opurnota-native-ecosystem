-- Video call chat (GK 2026-12-24): free text chat during video calls/bookings. Same number/link/app block as paid chat
-- (chat_private.contact_kind, needs 21 paid_chat). Messages visible to the two people ONLY while the call is on; history
-- stays in the database and is readable by admins (support.manage). Additive: no money or call billing touched.
-- Rollback: 40_video_call_chat_rollback.sql
create schema if not exists call_chat;
revoke all on schema call_chat from public, anon, authenticated;

create table if not exists call_chat.messages (
  id uuid primary key,
  call_key text not null,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  body text not null,
  created_at timestamptz not null default now()
);
create index if not exists call_chat_messages_call on call_chat.messages(call_key, created_at);
create index if not exists call_chat_messages_user on call_chat.messages(sender_id, created_at desc);
alter table call_chat.messages enable row level security;
revoke all on call_chat.messages from public, anon, authenticated;

-- Other person if me is a party of a LIVE video call/booking with this key, else null.
create or replace function call_chat.peer(p_call text, p_me uuid) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare r uuid; k text := split_part(p_call, ':', 1); i uuid;
begin
  begin i := split_part(p_call, ':', 2)::uuid; exception when others then return null; end;
  if k = 'call' then
    select case when d.caller_id = p_me then d.listener_id else d.caller_id end into r
    from public.cash_dispatches d join public.calls c on c.id = d.call_id
    where d.call_id = i and d.media = 'video' and d.state = 'connected' and c.ended_at is null
      and (d.caller_id = p_me or d.listener_id = p_me);
  elsif k = 'booking' then
    select case when b.guest_id = p_me then b.listener_id else b.guest_id end into r
    from booking.bookings b
    where b.id = i and b.media = 'video' and b.status = 'active' and b.ends_at > now()
      and (b.guest_id = p_me or b.listener_id = p_me);
  end if;
  return r;
end $$;
revoke all on function call_chat.peer(text, uuid) from public, anon, authenticated;

create or replace function public.call_chat_send(p_call text, p_client_id uuid, p_body text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid(); other uuid; s chat.settings := chat_private.settings();
  body text := btrim(coalesce(p_body, ''), E' \t\n\r'); kind text; earlier integer; until timestamptz;
  m call_chat.messages%rowtype;
begin
  if me is null or p_client_id is null then raise exception 'not_allowed' using errcode = '42501'; end if;
  select * into m from call_chat.messages where id = p_client_id;
  if found then
    if m.sender_id <> me then raise exception 'chat_client_id_taken' using errcode = '22023'; end if;
    return jsonb_build_object('ok', true, 'id', m.id, 'createdAt', m.created_at);
  end if;
  other := call_chat.peer(p_call, me);
  if other is null then raise exception 'call_not_active' using errcode = '22023'; end if;
  if chat_private.suspended_until(me) is not null then raise exception 'chat_suspended' using errcode = '42501'; end if;
  if chat_private.pair_blocked(me, other) then raise exception 'chat_blocked' using errcode = '42501'; end if;
  if chat_private.word_count(body) = 0 then raise exception 'chat_empty' using errcode = '22023'; end if;
  if chat_private.word_count(body) > s.max_words or char_length(body) > 1000 then raise exception 'chat_too_long' using errcode = '22023'; end if;
  kind := chat_private.contact_kind(body);
  if kind is not null then
    select count(*) into earlier from chat.violations where user_id = me;
    if s.warn_first and earlier = 0 then
      insert into chat.violations(user_id, kind, body, outcome) values (me, kind, body, 'warning');
      return jsonb_build_object('ok', false, 'error', 'contact_warning', 'kind', kind);
    end if;
    until := chat_private.now() + make_interval(days => s.suspension_days);
    insert into chat.violations(user_id, kind, body, outcome) values (me, kind, body, 'suspended');
    insert into chat.suspensions(user_id, starts_at, ends_at, reason) values (me, chat_private.now(), until, 'contact_' || kind);
    return jsonb_build_object('ok', false, 'error', 'contact_suspended', 'kind', kind, 'suspendedUntil', until);
  end if;
  insert into call_chat.messages(id, call_key, sender_id, recipient_id, body) values (p_client_id, p_call, me, other, body) returning * into m;
  return jsonb_build_object('ok', true, 'id', m.id, 'createdAt', m.created_at);
end $$;

-- Messages of the call that is on right now; empty once the call has ended.
create or replace function public.call_chat_list(p_call text, p_after timestamptz default null)
returns table (id uuid, sender_id uuid, body text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or call_chat.peer(p_call, auth.uid()) is null then return; end if;
  return query select m.id, m.sender_id, m.body, m.created_at from call_chat.messages m
    where m.call_key = p_call and (p_after is null or m.created_at > p_after) order by m.created_at limit 200;
end $$;

-- Admin: all video-call chats of one user, newest first.
create or replace function public.admin_call_chat_history(p_user uuid, p_before timestamptz default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  perform admin_core.require('support.manage');
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]'::jsonb) into result from (
    select m.id, m.call_key, m.body, m.created_at, m.sender_id, sp.nickname as sender_name, rp.nickname as recipient_name
    from call_chat.messages m
    join public.profiles sp on sp.id = m.sender_id join public.profiles rp on rp.id = m.recipient_id
    where (m.sender_id = p_user or m.recipient_id = p_user) and (p_before is null or m.created_at < p_before)
    order by m.created_at desc limit 100) x;
  return result;
end $$;

revoke all on function public.call_chat_send(text, uuid, text), public.call_chat_list(text, timestamptz),
  public.admin_call_chat_history(uuid, timestamptz) from public, anon;
grant execute on function public.call_chat_send(text, uuid, text), public.call_chat_list(text, timestamptz),
  public.admin_call_chat_history(uuid, timestamptz) to authenticated;
