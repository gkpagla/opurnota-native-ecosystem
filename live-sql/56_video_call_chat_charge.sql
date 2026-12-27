-- Video call chat becomes paid, with the SAME rules as the message page (GK 2026-12-27).
--   Guest: every message costs chat.settings.guest_price_paisa (now ৳1).
--   Listener: uses the SAME daily free count as the message page (chat.listener_daily / listener_free_per_day), then ৳1 each.
--   Applies to normal video calls and Full Friendly Session calls ('call:<id>' keys). Booking chat ('booking:<id>') stays free.
--   The whole amount goes to the platform. Ledger: 'charge' (sender) + 'platform' (user null), source = the MESSAGE id (never the
--   dispatch id), so the refer-bonus trigger (acts only on a cash_dispatches id) pays no bonus on messages. Call earnings unchanged.
--   Money is charged ONLY after the message is saved in the same transaction; a retry of the same client id returns the old answer, no 2nd charge.
--   A refused message raises an error and never ends the call.
--   Guest wallet vs running call: the call's end time (cash_dispatches.stop_at) was set from the balance at start, so after a message
--   charge it is cut to what the new balance can still pay (never extended). A message is refused if the balance would not cover the
--   minutes already used + 5 more seconds. Full Friendly Session 'full' mode (whole price already taken at start) needs no change;
--   'per_minute' mode is cut the same way. The wallet can never go negative (cash_post refuses).
--   Rollout order (nothing is charged until step 3): 1) paste this file (charging stays OFF), 2) OTA with the price text,
--   3) turn ON:  update call_chat.settings set charge_on = true;     Turn OFF again with = false.
--   When ON, a call that does not say the price was shown (older app) is refused with 'app_update_needed', never charged unseen.
-- Rollback: 56_video_call_chat_charge_rollback.sql
create table if not exists call_chat.settings (
  id boolean primary key default true check (id),
  charge_on boolean not null default false
);
insert into call_chat.settings(id, charge_on) values (true, false) on conflict do nothing;
alter table call_chat.settings enable row level security;
revoke all on call_chat.settings from public, anon, authenticated;

create table if not exists call_chat.charges (
  message_id uuid primary key references call_chat.messages(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('a', 'b')),
  paisa integer not null check (paisa >= 0),
  free boolean not null,
  created_at timestamptz not null default now()
);
create index if not exists call_chat_charges_created on call_chat.charges(created_at);
alter table call_chat.charges enable row level security;
revoke all on call_chat.charges from public, anon, authenticated;

drop function if exists public.call_chat_send(text, uuid, text);
create or replace function public.call_chat_send(p_call text, p_client_id uuid, p_body text, p_price_seen boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid(); other uuid; s chat.settings := chat_private.settings();
  body text := btrim(coalesce(p_body, ''), E' \t\n\r'); kind text; earlier integer; until timestamptz;
  m call_chat.messages%rowtype; ch call_chat.charges%rowtype;
  d public.cash_dispatches%rowtype; charging boolean := false; price integer := 0; is_free boolean := false; used integer;
  role_me text; bal bigint; new_stop timestamptz; left_free integer := 0;
begin
  if me is null or p_client_id is null then raise exception 'not_allowed' using errcode = '42501'; end if;
  select * into m from call_chat.messages where id = p_client_id;
  if found then
    if m.sender_id <> me then raise exception 'chat_client_id_taken' using errcode = '22023'; end if;
    select * into ch from call_chat.charges where message_id = m.id;
    return jsonb_build_object('ok', true, 'duplicate', true, 'id', m.id, 'createdAt', m.created_at,
      'chargedPaisa', coalesce(ch.paisa, 0), 'free', coalesce(ch.free, false),
      'freeLeft', case when coalesce(ch.role, '') = 'b' then chat_private.free_left(me) else 0 end,
      'balancePaisa', chat_private.balance(me));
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

  -- Price (only for calls, only when switched on). Lock order: dispatch -> listener_daily -> wallet (same as cash_close / chat_send).
  charging := split_part(p_call, ':', 1) = 'call' and coalesce((select charge_on from call_chat.settings where id), false);
  if charging then
    if not p_price_seen then raise exception 'app_update_needed' using errcode = '22023'; end if;
    select * into d from public.cash_dispatches where call_id = split_part(p_call, ':', 2)::uuid for update;
    if not found or d.state <> 'connected' or d.media <> 'video' or d.media_at is null
       or coalesce(d.stop_at, clock_timestamp()) <= clock_timestamp() or me not in (d.caller_id, d.listener_id) then
      raise exception 'call_not_active' using errcode = '22023';
    end if;
    if me = d.caller_id then
      role_me := 'a'; price := s.guest_price_paisa;
    else
      role_me := 'b';
      insert into chat.listener_daily(listener_id, day) values (me, chat_private.today()) on conflict do nothing;
      select free_used into used from chat.listener_daily where listener_id = me and day = chat_private.today() for update;
      if used < s.listener_free_per_day then is_free := true; price := 0; else price := s.listener_price_paisa; end if;
    end if;
    if price > 0 then
      select balance_paisa into bal from public.cash_wallets where user_id = me for update;
      bal := coalesce(bal, 0);
      if bal < price then raise exception 'low_balance' using errcode = '22023'; end if;
      if role_me = 'a' and d.customer_paisa > 0 and d.stop_at < clock_timestamp() + interval '10 years' then
        -- Cut the call end to what the Guest's balance after this message can still pay.
        if d.fs_session_id is null then
          new_stop := d.media_at + make_interval(secs => coalesce(d.free_seconds, 0)::double precision
            + ((bal - price) / d.customer_paisa)::double precision * 60);
        elsif d.fs_mode = 'per_minute' then
          new_stop := d.media_at + make_interval(secs => floor((bal - price)::numeric * d.fs_seconds / (d.fs_guest_paisa::numeric * 60)) * 60);
        end if;
        if new_stop is not null then
          if new_stop <= clock_timestamp() + interval '5 seconds' then raise exception 'low_balance' using errcode = '22023'; end if;
          if new_stop < d.stop_at then update public.cash_dispatches set stop_at = new_stop where id = d.id; end if;
        end if;
      end if;
    end if;
  end if;

  insert into call_chat.messages(id, call_key, sender_id, recipient_id, body) values (p_client_id, p_call, me, other, body) returning * into m;
  if charging then
    if is_free then update chat.listener_daily set free_used = free_used + 1 where listener_id = me and day = chat_private.today(); end if;
    if price > 0 then
      perform support_private.cash_post(me, 'charge', -price, m.id, 'ভিডিও কল চ্যাট মেসেজ');
      perform support_private.cash_post(null, 'platform', price, m.id, 'ভিডিও কল চ্যাট মেসেজ (প্ল্যাটফর্ম)');
    end if;
    insert into call_chat.charges(message_id, user_id, role, paisa, free) values (m.id, me, role_me, price, is_free);
    if role_me = 'b' then left_free := chat_private.free_left(me); end if;
  end if;
  return jsonb_build_object('ok', true, 'duplicate', false, 'id', m.id, 'createdAt', m.created_at,
    'chargedPaisa', price, 'free', is_free, 'freeLeft', left_free, 'balancePaisa', chat_private.balance(me));
end $$;

-- What the chat box shows before anyone types: price per message and, for a Listener, today's free messages left.
create or replace function public.call_chat_info(p_call text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid(); s chat.settings := chat_private.settings(); d public.cash_dispatches%rowtype; on_ boolean; r text;
begin
  if me is null or call_chat.peer(p_call, me) is null then return null; end if;
  on_ := split_part(p_call, ':', 1) = 'call' and coalesce((select charge_on from call_chat.settings where id), false);
  if not on_ then return jsonb_build_object('chargeOn', false); end if;
  select * into d from public.cash_dispatches where call_id = split_part(p_call, ':', 2)::uuid;
  r := case when d.caller_id = me then 'a' else 'b' end;
  return jsonb_build_object('chargeOn', true, 'role', r,
    'pricePaisa', case when r = 'a' then s.guest_price_paisa else s.listener_price_paisa end,
    'freeLeft', case when r = 'b' then chat_private.free_left(me) else 0 end,
    'balancePaisa', chat_private.balance(me));
end $$;

revoke all on function public.call_chat_send(text, uuid, text, boolean), public.call_chat_info(text) from public, anon;
grant execute on function public.call_chat_send(text, uuid, text, boolean), public.call_chat_info(text) to authenticated;

-- Admin chat summary: same keys as before + video call chat numbers (additive).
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
    'violations7d', (select count(*) from chat.violations where created_at > now() - interval '7 days'),
    'callMessagesToday', (select count(*) from call_chat.charges where created_at >= day_start),
    'callRevenueTodayPaisa', (select coalesce(sum(paisa), 0) from call_chat.charges where created_at >= day_start),
    'callRevenue30dPaisa', (select coalesce(sum(paisa), 0) from call_chat.charges where created_at >= now() - interval '30 days'));
end $$;
