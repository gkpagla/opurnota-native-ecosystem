-- Rollback of 56: video call chat free again (the 3-argument function from 40). Charges already taken stay in the ledger.
-- Quick switch-off without this file:  update call_chat.settings set charge_on = false;
drop function if exists public.call_chat_send(text, uuid, text, boolean);
drop function if exists public.call_chat_info(text);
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
revoke all on function public.call_chat_send(text, uuid, text) from public, anon;
grant execute on function public.call_chat_send(text, uuid, text) to authenticated;

create or replace function public.admin_chat_summary() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  day_start timestamptz := ((now() at time zone 'Asia/Dhaka')::date)::timestamp at time zone 'Asia/Dhaka';
begin
  perform admin_core.require('users.read');
  return jsonb_build_object(
    'messagesToday', (select count(*) from chat.charges where created_at >= day_start),
    'revenueTodayPaisa', (select coalesce(sum(paisa), 0) from chat.charges where created_at >= day_start),
    'revenue30dPaisa', (select coalesce(sum(paisa), 0) from chat.charges where created_at >= now() - interval '30 days'),
    'activeChats', (select count(*) from chat.conversations where status = 'active'),
    'openReports', (select count(*) from chat.reports where status = 'open'),
    'activeSuspensions', (select count(*) from chat.suspensions where lifted_at is null and ends_at > now()),
    'violations7d', (select count(*) from chat.violations where created_at > now() - interval '7 days'));
end $$;
-- Tables call_chat.settings / call_chat.charges are kept (history). To remove: drop table call_chat.charges, call_chat.settings;
