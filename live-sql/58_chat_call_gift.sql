-- 58: chat call icons + SMS gift. All switches start OFF. Additive: new tables/functions; chat_send, call_chat_send, chat_status get small edits.
-- Order of use for a Listener's message: daily free -> gifted SMS -> paid. Gifted SMS stay until used (no midnight reset). Money of a gift goes 100% to platform.
-- ROLLBACK: live-sql/58_chat_call_gift_rollback.sql
create table if not exists chat.gift_settings (
  id boolean primary key default true check (id),
  call_audio_on boolean not null default false,
  call_video_on boolean not null default false,
  gift_on boolean not null default false,
  packs integer[] not null default '{20,50,100}',
  updated_at timestamptz not null default now()
);
insert into chat.gift_settings(id) values (true) on conflict do nothing;
create table if not exists chat.gift_balance (listener_id uuid primary key references public.profiles(id), sms integer not null default 0 check (sms >= 0));
create table if not exists chat.gifts (
  message_id uuid primary key, guest_id uuid not null, listener_id uuid not null, sms integer not null, paisa integer not null, created_at timestamptz not null default now());
alter table chat.gift_settings enable row level security; alter table chat.gift_balance enable row level security; alter table chat.gifts enable row level security;
revoke all on chat.gift_settings, chat.gift_balance, chat.gifts from public, anon, authenticated;

-- Guest buys SMS for the Listener of this chat. One tap, price = guest chat price per SMS.
create or replace function public.chat_gift_send(p_conversation uuid, p_client_id uuid, p_count integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me public.profiles%rowtype := chat_private.member(); s chat.settings := chat_private.settings(); g chat.gift_settings;
  c chat.conversations%rowtype; paisa integer; m chat.messages%rowtype; body text;
begin
  if p_client_id is null then raise exception 'chat_client_id_required' using errcode = '22023'; end if;
  if me.role <> 'a' then raise exception 'not_allowed' using errcode = '42501'; end if;
  c := chat_private.party(p_conversation, me.id);
  select * into m from chat.messages where id = p_client_id;
  if found then return jsonb_build_object('ok', true, 'duplicate', true, 'balancePaisa', chat_private.balance(me.id)); end if;
  select * into g from chat.gift_settings where id;
  if not g.gift_on or not (p_count = any (g.packs)) then raise exception 'gift_off' using errcode = '22023'; end if;
  if c.status <> 'active' then raise exception 'chat_not_active' using errcode = '22023'; end if;
  if chat_private.suspended_until(me.id) is not null then raise exception 'chat_suspended' using errcode = '42501'; end if;
  if chat_private.pair_blocked(c.guest_id, c.listener_id) then raise exception 'chat_blocked' using errcode = '42501'; end if;
  paisa := p_count * s.guest_price_paisa;
  if chat_private.balance(me.id) < paisa then
    return jsonb_build_object('ok', false, 'error', 'low_balance', 'needPaisa', paisa, 'balancePaisa', chat_private.balance(me.id));
  end if;
  body := '🎁 ' || me.nickname || ' ' || translate(p_count::text, '0123456789', '০১২৩৪৫৬৭৮৯') || 'টি এসএমএস উপহার দিয়েছেন';
  insert into chat.messages(id, conversation_id, sender_id, body, created_at) values (p_client_id, c.id, me.id, body, chat_private.now()) returning * into m;
  perform support_private.cash_post(me.id, 'charge', -paisa, m.id, 'এসএমএস উপহার');
  perform support_private.cash_post(null, 'platform', paisa, m.id, 'এসএমএস উপহার (প্ল্যাটফর্ম)');
  insert into chat.gift_balance(listener_id, sms) values (c.listener_id, p_count)
    on conflict (listener_id) do update set sms = chat.gift_balance.sms + excluded.sms;
  insert into chat.gifts(message_id, guest_id, listener_id, sms, paisa) values (m.id, me.id, c.listener_id, p_count, paisa);
  update chat.conversations set last_message_at = m.created_at, last_preview = left(body, 80), guest_read_at = m.created_at where id = c.id;
  return jsonb_build_object('ok', true, 'duplicate', false, 'id', m.id, 'createdAt', m.created_at, 'paidPaisa', paisa, 'balancePaisa', chat_private.balance(me.id));
end $$;
revoke all on function public.chat_gift_send(uuid, uuid, integer) from public, anon;
grant execute on function public.chat_gift_send(uuid, uuid, integer) to authenticated;

-- chat_status: + switches and gifted SMS left (same single request, no new polling)
create or replace function public.chat_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me public.profiles%rowtype := chat_private.member(); s chat.settings := chat_private.settings(); g chat.gift_settings;
begin
  select * into g from chat.gift_settings where id;
  return jsonb_build_object(
    'role', me.role,
    'guestPricePaisa', s.guest_price_paisa, 'listenerPricePaisa', s.listener_price_paisa,
    'listenerFreePerDay', s.listener_free_per_day, 'maxWords', s.max_words,
    'freeLeft', case when me.role = 'b' then chat_private.free_left(me.id) else 0 end,
    'giftLeft', case when me.role = 'b' then coalesce((select sms from chat.gift_balance where listener_id = me.id), 0) else 0 end,
    'callAudioOn', g.call_audio_on, 'callVideoOn', g.call_video_on, 'giftOn', g.gift_on, 'giftPacks', to_jsonb(g.packs),
    'balancePaisa', chat_private.balance(me.id),
    'suspendedUntil', chat_private.suspended_until(me.id),
    'warnings', (select count(*) from chat.violations where user_id = me.id),
    'unread', (select count(*) from chat.conversations c join chat.messages m on m.conversation_id = c.id
               where me.id in (c.guest_id, c.listener_id) and m.sender_id <> me.id
                 and m.created_at > coalesce(case when me.id = c.guest_id then c.guest_read_at else c.listener_read_at end, '-infinity')),
    'requests', (select count(*) from chat.conversations c where me.id in (c.guest_id, c.listener_id)
                 and c.status = 'requested' and c.requested_by <> me.id));
end $$;

-- chat_send: listener order = free -> gift -> paid (rest unchanged)
create or replace function public.chat_send(p_conversation uuid, p_client_id uuid, p_body text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles%rowtype := chat_private.member(); s chat.settings := chat_private.settings(); c chat.conversations%rowtype;
  body text := btrim(coalesce(p_body, ''), E' \t\n\r'); words integer; kind text; earlier integer; until timestamptz; price integer;
  is_free boolean := false; is_gift boolean := false; used integer; m chat.messages%rowtype; ch chat.charges%rowtype;
begin
  if p_client_id is null then raise exception 'chat_client_id_required' using errcode = '22023'; end if;
  c := chat_private.party(p_conversation, me.id);
  select * into m from chat.messages where id = p_client_id;
  if found then
    if m.sender_id <> me.id or m.conversation_id <> c.id then raise exception 'chat_client_id_taken' using errcode = '22023'; end if;
    select * into ch from chat.charges where message_id = m.id;
    return jsonb_build_object('ok', true, 'duplicate', true, 'id', m.id, 'createdAt', m.created_at,
      'chargedPaisa', coalesce(ch.paisa, 0), 'free', coalesce(ch.free, false),
      'freeLeft', case when me.role = 'b' then chat_private.free_left(me.id) else 0 end, 'balancePaisa', chat_private.balance(me.id));
  end if;
  if c.status <> 'active' then raise exception 'chat_not_active' using errcode = '22023'; end if;
  until := chat_private.suspended_until(me.id);
  if until is not null then raise exception 'chat_suspended' using errcode = '42501'; end if;
  if chat_private.pair_blocked(c.guest_id, c.listener_id) then raise exception 'chat_blocked' using errcode = '42501'; end if;
  words := chat_private.word_count(body);
  if words = 0 then raise exception 'chat_empty' using errcode = '22023'; end if;
  if words > s.max_words or char_length(body) > 1000 then raise exception 'chat_too_long' using errcode = '22023'; end if;
  kind := chat_private.contact_kind(body);
  if kind is not null then
    select count(*) into earlier from chat.violations where user_id = me.id;
    if s.warn_first and earlier = 0 then
      insert into chat.violations(user_id, conversation_id, kind, body, outcome) values (me.id, c.id, kind, body, 'warning');
      return jsonb_build_object('ok', false, 'error', 'contact_warning', 'kind', kind);
    end if;
    until := chat_private.now() + make_interval(days => s.suspension_days);
    insert into chat.violations(user_id, conversation_id, kind, body, outcome) values (me.id, c.id, kind, body, 'suspended');
    insert into chat.suspensions(user_id, starts_at, ends_at, reason) values (me.id, chat_private.now(), until, 'contact_' || kind);
    return jsonb_build_object('ok', false, 'error', 'contact_suspended', 'kind', kind, 'suspendedUntil', until);
  end if;
  if me.role = 'a' then
    price := s.guest_price_paisa;
  else
    insert into chat.listener_daily(listener_id, day) values (me.id, chat_private.today()) on conflict do nothing;
    select free_used into used from chat.listener_daily where listener_id = me.id and day = chat_private.today() for update;
    if used < s.listener_free_per_day then
      is_free := true; price := 0;
    else
      update chat.gift_balance set sms = sms - 1 where listener_id = me.id and sms > 0;
      if found then is_gift := true; price := 0; else price := s.listener_price_paisa; end if;
    end if;
  end if;
  if price > 0 and chat_private.balance(me.id) < price then
    return jsonb_build_object('ok', false, 'error', 'low_balance', 'needPaisa', price, 'balancePaisa', chat_private.balance(me.id));
  end if;
  insert into chat.messages(id, conversation_id, sender_id, body, created_at) values (p_client_id, c.id, me.id, body, chat_private.now()) returning * into m;
  if is_free then update chat.listener_daily set free_used = free_used + 1 where listener_id = me.id and day = chat_private.today(); end if;
  if price > 0 then
    perform support_private.cash_post(me.id, 'charge', -price, m.id, 'চ্যাট মেসেজ');
    perform support_private.cash_post(null, 'platform', price, m.id, 'চ্যাট মেসেজ (প্ল্যাটফর্ম)');
  end if;
  insert into chat.charges(message_id, user_id, role, paisa, free) values (m.id, me.id, me.role, price, is_free or is_gift);
  update chat.conversations set last_message_at = m.created_at, last_preview = left(body, 80),
    guest_read_at = case when me.id = guest_id then m.created_at else guest_read_at end,
    listener_read_at = case when me.id = listener_id then m.created_at else listener_read_at end where id = c.id;
  return jsonb_build_object('ok', true, 'duplicate', false, 'id', m.id, 'createdAt', m.created_at, 'chargedPaisa', price, 'free', is_free or is_gift,
    'freeLeft', case when me.role = 'b' then chat_private.free_left(me.id) else 0 end, 'balancePaisa', chat_private.balance(me.id));
end $$;

-- call_chat_send: same order (only matters when call_chat.settings.charge_on = true)
create or replace function public.call_chat_send(p_call text, p_client_id uuid, p_body text, p_price_seen boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid(); other uuid; s chat.settings := chat_private.settings();
  body text := btrim(coalesce(p_body, ''), E' \t\n\r'); kind text; earlier integer; until timestamptz;
  m call_chat.messages%rowtype; ch call_chat.charges%rowtype;
  d public.cash_dispatches%rowtype; charging boolean := false; price integer := 0; is_free boolean := false; is_gift boolean := false; used integer;
  role_me text; bal bigint; new_stop timestamptz; left_free integer := 0;
begin
  if me is null or p_client_id is null then raise exception 'not_allowed' using errcode = '42501'; end if;
  select * into m from call_chat.messages where id = p_client_id;
  if found then
    if m.sender_id <> me then raise exception 'chat_client_id_taken' using errcode = '22023'; end if;
    select * into ch from call_chat.charges where message_id = m.id;
    return jsonb_build_object('ok', true, 'duplicate', true, 'id', m.id, 'createdAt', m.created_at,
      'chargedPaisa', coalesce(ch.paisa, 0), 'free', coalesce(ch.free, false),
      'freeLeft', case when coalesce(ch.role, '') = 'b' then chat_private.free_left(me) else 0 end, 'balancePaisa', chat_private.balance(me));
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
      if used < s.listener_free_per_day then is_free := true; price := 0;
      else
        update chat.gift_balance set sms = sms - 1 where listener_id = me and sms > 0;
        if found then is_gift := true; price := 0; else price := s.listener_price_paisa; end if;
      end if;
    end if;
    if price > 0 then
      select balance_paisa into bal from public.cash_wallets where user_id = me for update;
      bal := coalesce(bal, 0);
      if bal < price then raise exception 'low_balance' using errcode = '22023'; end if;
      if role_me = 'a' and d.customer_paisa > 0 and d.stop_at < clock_timestamp() + interval '10 years' then
        if d.fs_session_id is null then
          new_stop := d.media_at + make_interval(secs => coalesce(d.free_seconds, 0)::double precision + ((bal - price) / d.customer_paisa)::double precision * 60);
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
    insert into call_chat.charges(message_id, user_id, role, paisa, free) values (m.id, me, role_me, price, is_free or is_gift);
    if role_me = 'b' then left_free := chat_private.free_left(me); end if;
  end if;
  return jsonb_build_object('ok', true, 'duplicate', false, 'id', m.id, 'createdAt', m.created_at,
    'chargedPaisa', price, 'free', is_free or is_gift, 'freeLeft', left_free, 'balancePaisa', chat_private.balance(me));
end $$;

-- Admin: read + switch (rates.manage, reason + audit)
create or replace function public.admin_chat_gift_get() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare g chat.gift_settings;
begin
  perform admin_core.require('rates.read');
  select * into g from chat.gift_settings where id;
  return jsonb_build_object('callAudioOn', g.call_audio_on, 'callVideoOn', g.call_video_on, 'giftOn', g.gift_on, 'packs', to_jsonb(g.packs),
    'giftsSold30d', (select coalesce(sum(sms), 0) from chat.gifts where created_at > now() - interval '30 days'),
    'giftRevenue30dPaisa', (select coalesce(sum(paisa), 0) from chat.gifts where created_at > now() - interval '30 days'));
end $$;
create or replace function public.admin_chat_gift_set(p_audio boolean, p_video boolean, p_gift boolean, p_packs integer[], p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := admin_core.require('rates.manage'); why text := nullif(btrim(p_reason), ''); b chat.gift_settings; a chat.gift_settings;
begin
  if why is null or char_length(why) < 5 then raise exception 'Reason required' using errcode = '22023'; end if;
  if p_packs is not null and (cardinality(p_packs) = 0 or cardinality(p_packs) > 6 or exists (select 1 from unnest(p_packs) x where x < 1 or x > 1000)) then
    raise exception 'Bad packs' using errcode = '22023'; end if;
  select * into b from chat.gift_settings where id for update;
  update chat.gift_settings set call_audio_on = coalesce(p_audio, call_audio_on), call_video_on = coalesce(p_video, call_video_on),
    gift_on = coalesce(p_gift, gift_on), packs = coalesce(p_packs, packs), updated_at = now() where id returning * into a;
  perform admin_core.write_audit(actor, 'chat.gift_settings', 'chat_gift_settings', 'chat', why, to_jsonb(b) - 'updated_at', to_jsonb(a) - 'updated_at', 'rpc');
end $$;
revoke all on function public.admin_chat_gift_get(), public.admin_chat_gift_set(boolean, boolean, boolean, integer[], text) from public, anon;
grant execute on function public.admin_chat_gift_get(), public.admin_chat_gift_set(boolean, boolean, boolean, integer[], text) to authenticated;
