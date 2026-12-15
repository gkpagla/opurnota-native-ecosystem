-- Paid live chat between a Guest and a Listener (GK 2026-12-15).
-- SANDBOX / STAGING ONLY. Production needs GK's separate OK.
--
-- Flow: one side "knocks" (chat request), the other accepts, then both chat. Realtime delivery through
-- Supabase Realtime on chat.messages / chat.conversations; row security lets only the two people read.
--
-- Money (GK 2026-12-15, all to the platform, paisa only):
--   Guest pays guest_price_paisa (default ৳1) for every message.
--   Listener gets listener_free_per_day free messages (default 10, total per Listener per Dhaka day),
--   then pays listener_price_paisa (default ৳1) per message. Admin changes all three.
-- Charged only when the message is saved, in the same transaction. The client message id is the primary key
-- and the ledger source, so a retry returns the first result and can never charge twice
-- (live UNIQUE(kind, source) on cash_ledger also stops it).
-- Money moves only through the live support_private.cash_post with EXISTING ledger kinds (no live table change):
--   sender 'charge' -paisa, platform 'platform' +paisa, source = message id. Note text says it is chat.
--   chat.charges records every charge so finance can separate chat from session charges.
--
-- Rules mirrored from packages/shared-core/src/chat.ts (tests/sandbox-e2e journey 10 checks both agree):
--   max 120 words / 1000 characters, never empty; no number at all (any English or Bangla digit, or 5+
--   spelled-out number words in a row, GK 2026-12-15: no digit count), no e-mail, links, outside apps
--   (WhatsApp, Telegram, ...). Only in Guest-Listener chat: the live Admin support chat is unchanged. First offence = warning,
--   after that = chat suspension for suspension_days (default 7). Admin can lift it. Report button.
-- Chat block (GK 2026-12-15): chat.message_blocks stops chat only. The blocked person cannot message the blocker
-- and does not see the blocker online in the chat list. Calls and booking are not touched, and the existing
-- call block (safety.user_blocks) does not stop chat: one block never blocks everything.
--
-- Gate: every Guest/Listener RPC needs the flag chat.paid_messages (default OFF). Admin RPCs work regardless.

create schema chat;
create schema chat_private;
revoke all on schema chat from public, anon, authenticated;
revoke all on schema chat_private from public, anon, authenticated;

-- growth.feature_flags comes from supabase/sandbox/v3 (always applied before this file on staging).
do $$
begin
  if to_regclass('growth.feature_flags') is not null then
    insert into growth.feature_flags(key, enabled, allowed_roles, description, locked_off)
    values ('chat.paid_messages', false, array['a','b'], 'Paid live chat between Guest and Listener (৳ per message, Listener daily free count)', false)
    on conflict (key) do nothing;
  end if;
end;
$$;

-- Tables ----------------------------------------------------------------------------------------

create table chat.settings (
  id boolean primary key default true check (id),
  guest_price_paisa integer not null default 100 check (guest_price_paisa between 0 and 100000),
  listener_price_paisa integer not null default 100 check (listener_price_paisa between 0 and 100000),
  listener_free_per_day integer not null default 10 check (listener_free_per_day between 0 and 1000),
  max_words integer not null default 120 check (max_words between 1 and 500),
  suspension_days integer not null default 7 check (suspension_days between 1 and 365),
  warn_first boolean not null default true,
  updated_by uuid,
  updated_at timestamptz not null default now()
);
insert into chat.settings default values;

create table chat.conversations (
  id uuid primary key default gen_random_uuid(),
  guest_id uuid not null references public.profiles(id) on delete cascade,
  listener_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'requested' check (status in ('requested', 'active', 'declined', 'closed')),
  requested_by uuid not null,
  requested_at timestamptz not null default now(),
  responded_at timestamptz,
  closed_by uuid,
  last_message_at timestamptz,
  last_preview text,
  guest_read_at timestamptz,
  listener_read_at timestamptz,
  created_at timestamptz not null default now(),
  unique (guest_id, listener_id),
  check (guest_id <> listener_id),
  check (requested_by in (guest_id, listener_id))
);
create index chat_conversations_listener on chat.conversations(listener_id, last_message_at desc nulls last);
create index chat_conversations_guest on chat.conversations(guest_id, last_message_at desc nulls last);

-- No money columns here: this table is streamed to both people by Realtime.
create table chat.messages (
  id uuid primary key,                       -- client message id (idempotency key)
  conversation_id uuid not null references chat.conversations(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index chat_messages_conversation on chat.messages(conversation_id, created_at desc, id desc);

create table chat.charges (
  message_id uuid primary key references chat.messages(id) on delete cascade,
  user_id uuid not null,
  role text not null check (role in ('a', 'b')),
  paisa integer not null check (paisa >= 0),
  free boolean not null,
  created_at timestamptz not null default now()
);
create index chat_charges_at on chat.charges(created_at);

-- Listener free messages used per Dhaka day.
create table chat.listener_daily (
  listener_id uuid not null references public.profiles(id) on delete cascade,
  day date not null,
  free_used integer not null default 0 check (free_used >= 0),
  primary key (listener_id, day)
);

create table chat.message_blocks (
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index chat_message_blocks_blocked on chat.message_blocks(blocked_id);

-- Refused contact-sharing attempts. The refused text is kept for Admin review only.
create table chat.violations (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  conversation_id uuid references chat.conversations(id) on delete set null,
  kind text not null check (kind in ('number', 'email', 'link', 'app')),
  body text not null,
  outcome text not null check (outcome in ('warning', 'suspended')),
  created_at timestamptz not null default now()
);
create index chat_violations_user on chat.violations(user_id, created_at desc);

create table chat.suspensions (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null,
  reason text not null,
  created_by uuid,                            -- null = automatic (contact sharing)
  lifted_at timestamptz,
  lifted_by uuid,
  lift_reason text,
  check (ends_at > starts_at)
);
create index chat_suspensions_user on chat.suspensions(user_id, ends_at desc);

create table chat.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  reported_id uuid not null references public.profiles(id) on delete cascade,
  conversation_id uuid not null references chat.conversations(id) on delete cascade,
  message_id uuid,
  message_body text,                          -- snapshot so Admin does not need to open the whole chat
  category text not null,
  details text check (details is null or char_length(details) <= 1000),
  status text not null default 'open' check (status in ('open', 'actioned', 'dismissed')),
  review_note text,
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create index chat_reports_status on chat.reports(status, created_at desc);

alter table chat.settings enable row level security;
alter table chat.conversations enable row level security;
alter table chat.messages enable row level security;
alter table chat.charges enable row level security;
alter table chat.listener_daily enable row level security;
alter table chat.message_blocks enable row level security;
alter table chat.violations enable row level security;
alter table chat.suspensions enable row level security;
alter table chat.reports enable row level security;

-- Realtime reads only these two, and only the two people in the conversation.
create policy chat_conversations_party on chat.conversations for select to authenticated
  using ((select auth.uid()) in (guest_id, listener_id));
create policy chat_messages_party on chat.messages for select to authenticated
  using (exists (select 1 from chat.conversations c where c.id = conversation_id
                 and (select auth.uid()) in (c.guest_id, c.listener_id)));

-- Helpers ---------------------------------------------------------------------------------------

-- Server clock in one place, so the sandbox tests can move the day.
create function chat_private.now() returns timestamptz
language sql volatile set search_path to '' as $$ select clock_timestamp() $$;

create function chat_private.today() returns date
language sql volatile set search_path to '' as $$ select (chat_private.now() at time zone 'Asia/Dhaka')::date $$;

create function chat_private.settings() returns chat.settings
language sql stable security definer set search_path to '' as $$ select * from chat.settings where id $$;

-- Same steps and order as normalizeChatText + findContactInfo in packages/shared-core/src/chat.ts.
create function chat_private.contact_kind(p_text text) returns text
language plpgsql immutable set search_path to '' as $$
declare
  t text := replace(lower(coalesce(p_text, '')), E'য়', E'য়');
  w text[];
  -- Generated from CHAT_NUMBER_WORDS / CHAT_APP_WORDS / CHAT_APP_PREFIXES in packages/shared-core/src/chat.ts.
  words text[][] := array[['zero','0'],['one','1'],['two','2'],['three','3'],['four','4'],['five','5'],['six','6'],['seven','7'],['eight','8'],['nine','9'],['শূন্য','0'],['এক','1'],['দুই','2'],['তিন','3'],['চার','4'],['পাঁচ','5'],['ছয়','6'],['সাত','7'],['আট','8'],['নয়','9'],['shunno','0'],['sunno','0'],['dui','2'],['tin','3'],['char','4'],['panch','5'],['pach','5'],['chhoy','6'],['choy','6'],['saat','7'],['noy','9']];
  whole_words text := 'whatsapp|whats app|watsapp|whatsap|telegram|imo|viber|messenger|instagram|insta|facebook|snapchat|gmail|yahoo|hotmail|skype|botim|wechat|line id|fb id|ইমো|ইমোতে|ইমোর';
  starts text := 'হোয়াটসঅ্যাপ|হোয়াটসআপ|হোয়াটস অ্যাপ|হোয়াটসাপ|টেলিগ্রাম|ভাইবার|মেসেঞ্জার|ফেসবুক|ইনস্টাগ্রাম|জিমেইল|স্কাইপ';
begin
  t := translate(t, E'০১২৩৪৫৬৭৮৯', '0123456789');
  if t ~ '[0-9]' then return 'number'; end if;
  foreach w slice 1 in array words loop
    t := replace(t, w[1], w[2]);
  end loop;
  if regexp_replace(t, E'([0-9])[ \\t\\n\\r._,/()+*#-]+(?=[0-9])', E'\\1', 'g') ~ '[0-9]{5,}' then return 'number'; end if;
  if t ~ E'[a-z0-9._%+-]+ ?(@|\\(at\\)|\\[at\\]) ?[a-z0-9-]+' then return 'email'; end if;
  if t ~ E'(https?://|www\\.|t\\.me/|wa\\.me/|bit\\.ly|[a-z0-9-]+(\\.| dot )(com|net|org|info|xyz|me|io|bd|link|ly|co|in|app|site|online|top|shop)(?![a-z]))' then
    return 'link';
  end if;
  if t ~ ('(^|[^a-z0-9ঀ-৿])((' || whole_words || ')([^a-z0-9ঀ-৿]|$)|(' || starts || '))') then return 'app'; end if;
  return null;
end;
$$;

create function chat_private.word_count(p_text text) returns integer
language sql immutable set search_path to '' as $$
  select case when btrim(coalesce(p_text, ''), E' \t\n\r') = '' then 0
              else cardinality(regexp_split_to_array(btrim(p_text, E' \t\n\r'), E'[ \\t\\n\\r]+')) end;
$$;

-- Signed-in Guest or Listener, account not blocked, flag ON for them.
create function chat_private.member() returns public.profiles
language plpgsql stable security definer set search_path to '' as $$
declare
  me public.profiles%rowtype;
begin
  select * into me from public.profiles where id = auth.uid();
  if not found or me.role not in ('a', 'b') then
    raise exception 'Account access required' using errcode = '42501';
  end if;
  if support_private.is_blocked(me.id) then
    raise exception 'Account blocked' using errcode = '42501';
  end if;
  if to_regprocedure('growth.flag_on(text,uuid)') is null or not growth.flag_on('chat.paid_messages', me.id) then
    raise exception 'feature_off:chat.paid_messages' using errcode = '42501';
  end if;
  return me;
end;
$$;

create function chat_private.suspended_until(p_user uuid) returns timestamptz
language sql stable security definer set search_path to '' as $$
  select max(ends_at) from chat.suspensions
  where user_id = p_user and lifted_at is null and ends_at > chat_private.now();
$$;

-- Chat block in either direction stops chat. The call block (safety.user_blocks) is separate on purpose.
create function chat_private.pair_blocked(p_a uuid, p_b uuid) returns boolean
language sql stable security definer set search_path to '' as $$
  select exists (select 1 from chat.message_blocks
                 where (blocker_id = p_a and blocked_id = p_b) or (blocker_id = p_b and blocked_id = p_a));
$$;

create function chat_private.party(p_conversation uuid, p_me uuid) returns chat.conversations
language plpgsql security definer set search_path to '' as $$
declare
  c chat.conversations%rowtype;
begin
  select * into c from chat.conversations where id = p_conversation for update;
  if not found or p_me not in (c.guest_id, c.listener_id) then
    raise exception 'chat_not_found' using errcode = '22023';
  end if;
  return c;
end;
$$;

create function chat_private.balance(p_user uuid) returns bigint
language sql stable security definer set search_path to '' as $$
  select coalesce((select balance_paisa from public.cash_wallets where user_id = p_user), 0);
$$;

create function chat_private.free_left(p_listener uuid) returns integer
language sql stable security definer set search_path to '' as $$
  select greatest(0, (select listener_free_per_day from chat.settings where id)
    - coalesce((select free_used from chat.listener_daily where listener_id = p_listener and day = chat_private.today()), 0));
$$;

-- App RPCs --------------------------------------------------------------------------------------

-- My chat state: prices, free messages left today, suspension, unread count, balance.
create function public.chat_status() returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare
  me public.profiles%rowtype := chat_private.member();
  s chat.settings := chat_private.settings();
begin
  return jsonb_build_object(
    'role', me.role,
    'guestPricePaisa', s.guest_price_paisa, 'listenerPricePaisa', s.listener_price_paisa,
    'listenerFreePerDay', s.listener_free_per_day, 'maxWords', s.max_words,
    'freeLeft', case when me.role = 'b' then chat_private.free_left(me.id) else 0 end,
    'balancePaisa', chat_private.balance(me.id),
    'suspendedUntil', chat_private.suspended_until(me.id),
    'warnings', (select count(*) from chat.violations where user_id = me.id),
    'unread', (select count(*) from chat.conversations c join chat.messages m on m.conversation_id = c.id
               where me.id in (c.guest_id, c.listener_id) and m.sender_id <> me.id
                 and m.created_at > coalesce(case when me.id = c.guest_id then c.guest_read_at else c.listener_read_at end, '-infinity')),
    'requests', (select count(*) from chat.conversations c where me.id in (c.guest_id, c.listener_id)
                 and c.status = 'requested' and c.requested_by <> me.id));
end;
$$;

-- People I can knock. Guest: online Listeners (live list, minus blocks). Listener: Guests I talked to before
-- (instant session, booking or chat in the last 90 days).
create function public.chat_contacts()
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
      ), guests as (select gid, max(at) as at from past group by gid)
      select p.id, p.nickname, p.avatar_url, false, c.id, c.status
      from guests g join public.profiles p on p.id = g.gid and p.role = 'a'
      left join chat.conversations c on c.guest_id = p.id and c.listener_id = me.id
      where not chat_private.pair_blocked(me.id, p.id) and not support_private.is_blocked(p.id)
      order by g.at desc limit 100;
  end if;
end;
$$;

-- Knock = chat request. Re-knocking after decline/close reopens the same conversation as a request.
create function public.chat_knock(p_user uuid) returns uuid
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
  if (select count(*) from chat.conversations where requested_by = me.id
        and requested_at > chat_private.now() - interval '24 hours' and status = 'requested') >= 30 then
    raise exception 'chat_too_many_requests' using errcode = '22023';
  end if;
  select * into c from chat.conversations where guest_id = g and listener_id = l for update;
  if not found then
    insert into chat.conversations(guest_id, listener_id, requested_by, requested_at)
      values (g, l, me.id, chat_private.now()) returning * into c;
  elsif c.status in ('declined', 'closed') then
    update chat.conversations set status = 'requested', requested_by = me.id, requested_at = chat_private.now(),
      responded_at = null, closed_by = null where id = c.id;
  elsif c.status = 'requested' and c.requested_by <> me.id then
    -- Both knocked each other: that is a yes from both.
    update chat.conversations set status = 'active', responded_at = chat_private.now() where id = c.id;
  end if;
  return c.id;
end;
$$;

-- Only the person who was knocked answers.
create function public.chat_respond(p_conversation uuid, p_accept boolean) returns text
language plpgsql security definer set search_path to '' as $$
declare
  me public.profiles%rowtype := chat_private.member();
  c chat.conversations := chat_private.party(p_conversation, me.id);
  next_status text := case when p_accept then 'active' else 'declined' end;
begin
  if c.status <> 'requested' or c.requested_by = me.id then
    raise exception 'chat_not_requested' using errcode = '22023';
  end if;
  if p_accept and chat_private.pair_blocked(c.guest_id, c.listener_id) then
    raise exception 'chat_blocked' using errcode = '42501';
  end if;
  update chat.conversations set status = next_status, responded_at = chat_private.now() where id = c.id;
  return next_status;
end;
$$;

create function public.chat_close(p_conversation uuid) returns void
language plpgsql security definer set search_path to '' as $$
declare
  me public.profiles%rowtype := chat_private.member();
  c chat.conversations := chat_private.party(p_conversation, me.id);
begin
  if c.status in ('active', 'requested') then
    update chat.conversations set status = 'closed', closed_by = me.id where id = c.id;
  end if;
end;
$$;

-- Send one message. Validation, contact check, balance, charge and save happen in this one transaction.
-- Answers {ok:true,...} or {ok:false,error:'contact_warning'|'contact_suspended'|'low_balance',...}
-- (those are answers, not errors, so the warning / suspension record is kept). Other problems raise.
create function public.chat_send(p_conversation uuid, p_client_id uuid, p_body text) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare
  me public.profiles%rowtype := chat_private.member();
  s chat.settings := chat_private.settings();
  c chat.conversations%rowtype;
  body text := btrim(coalesce(p_body, ''), E' \t\n\r');
  words integer;
  kind text;
  earlier integer;
  until timestamptz;
  price integer;
  is_free boolean := false;
  used integer;
  m chat.messages%rowtype;
  ch chat.charges%rowtype;
begin
  if p_client_id is null then raise exception 'chat_client_id_required' using errcode = '22023'; end if;
  c := chat_private.party(p_conversation, me.id);   -- locks the conversation row

  -- Retry of a message that was already saved: same answer, no second charge.
  select * into m from chat.messages where id = p_client_id;
  if found then
    if m.sender_id <> me.id or m.conversation_id <> c.id then
      raise exception 'chat_client_id_taken' using errcode = '22023';
    end if;
    select * into ch from chat.charges where message_id = m.id;
    return jsonb_build_object('ok', true, 'duplicate', true, 'id', m.id, 'createdAt', m.created_at,
      'chargedPaisa', coalesce(ch.paisa, 0), 'free', coalesce(ch.free, false),
      'freeLeft', case when me.role = 'b' then chat_private.free_left(me.id) else 0 end,
      'balancePaisa', chat_private.balance(me.id));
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
    insert into chat.suspensions(user_id, starts_at, ends_at, reason)
      values (me.id, chat_private.now(), until, 'contact_' || kind);
    return jsonb_build_object('ok', false, 'error', 'contact_suspended', 'kind', kind, 'suspendedUntil', until);
  end if;

  -- Price: Guest always pays; Listener uses today's free messages first (row lock = no race on the count).
  if me.role = 'a' then
    price := s.guest_price_paisa;
  else
    insert into chat.listener_daily(listener_id, day) values (me.id, chat_private.today()) on conflict do nothing;
    select free_used into used from chat.listener_daily where listener_id = me.id and day = chat_private.today() for update;
    if used < s.listener_free_per_day then
      is_free := true; price := 0;
    else
      price := s.listener_price_paisa;
    end if;
  end if;

  if price > 0 and chat_private.balance(me.id) < price then
    return jsonb_build_object('ok', false, 'error', 'low_balance', 'needPaisa', price, 'balancePaisa', chat_private.balance(me.id));
  end if;

  insert into chat.messages(id, conversation_id, sender_id, body, created_at)
    values (p_client_id, c.id, me.id, body, chat_private.now()) returning * into m;
  if is_free then
    update chat.listener_daily set free_used = free_used + 1 where listener_id = me.id and day = chat_private.today();
  end if;
  if price > 0 then
    perform support_private.cash_post(me.id, 'charge', -price, m.id, 'চ্যাট মেসেজ');
    perform support_private.cash_post(null, 'platform', price, m.id, 'চ্যাট মেসেজ (প্ল্যাটফর্ম)');
  end if;
  insert into chat.charges(message_id, user_id, role, paisa, free) values (m.id, me.id, me.role, price, is_free);
  update chat.conversations set last_message_at = m.created_at, last_preview = left(body, 80),
    guest_read_at = case when me.id = guest_id then m.created_at else guest_read_at end,
    listener_read_at = case when me.id = listener_id then m.created_at else listener_read_at end
    where id = c.id;

  return jsonb_build_object('ok', true, 'duplicate', false, 'id', m.id, 'createdAt', m.created_at,
    'chargedPaisa', price, 'free', is_free,
    'freeLeft', case when me.role = 'b' then chat_private.free_left(me.id) else 0 end,
    'balancePaisa', chat_private.balance(me.id));
end;
$$;

create function public.chat_my_conversations()
returns table(conversation_id uuid, other_id uuid, other_nickname text, other_avatar_url text, status text,
              requested_by_me boolean, requested_at timestamptz, last_message_at timestamptz, last_preview text,
              unread integer, message_blocked_by_me boolean)
language plpgsql stable security definer set search_path to '' as $$
declare
  me public.profiles%rowtype := chat_private.member();
begin
  return query
    select c.id, p.id, p.nickname, p.avatar_url, c.status, c.requested_by = me.id, c.requested_at,
           c.last_message_at, c.last_preview,
           (select count(*)::integer from chat.messages m where m.conversation_id = c.id and m.sender_id <> me.id
              and m.created_at > coalesce(case when me.id = c.guest_id then c.guest_read_at else c.listener_read_at end, '-infinity')),
           exists (select 1 from chat.message_blocks b where b.blocker_id = me.id and b.blocked_id = p.id)
    from chat.conversations c
    join public.profiles p on p.id = case when me.id = c.guest_id then c.listener_id else c.guest_id end
    where me.id in (c.guest_id, c.listener_id)
      -- The blocked person no longer sees a chat with the person who blocked them.
      and not exists (select 1 from chat.message_blocks b where b.blocker_id = p.id and b.blocked_id = me.id)
    order by coalesce(c.last_message_at, c.requested_at) desc
    limit 200;
end;
$$;

create function public.chat_messages(p_conversation uuid, p_before timestamptz default null, p_limit integer default 50)
returns table(id uuid, sender_id uuid, body text, created_at timestamptz)
language plpgsql security definer set search_path to '' as $$
declare
  me public.profiles%rowtype := chat_private.member();
begin
  if not exists (select 1 from chat.conversations c where c.id = p_conversation and me.id in (c.guest_id, c.listener_id)) then
    raise exception 'chat_not_found' using errcode = '22023';
  end if;
  return query
    select m.id, m.sender_id, m.body, m.created_at from chat.messages m
    where m.conversation_id = p_conversation and (p_before is null or m.created_at < p_before)
    order by m.created_at desc, m.id desc
    limit least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$$;

create function public.chat_mark_read(p_conversation uuid) returns void
language plpgsql security definer set search_path to '' as $$
declare
  me public.profiles%rowtype := chat_private.member();
begin
  update chat.conversations set
    guest_read_at = case when me.id = guest_id then chat_private.now() else guest_read_at end,
    listener_read_at = case when me.id = listener_id then chat_private.now() else listener_read_at end
  where id = p_conversation and me.id in (guest_id, listener_id);
end;
$$;

-- Message-only block: stops chat with this person; calls and booking stay open.
create function public.chat_set_message_block(p_user uuid, p_blocked boolean) returns void
language plpgsql security definer set search_path to '' as $$
declare
  me public.profiles%rowtype := chat_private.member();
begin
  if p_user is null or p_user = me.id or not exists (select 1 from public.profiles where id = p_user and role in ('a', 'b')) then
    raise exception 'chat_user_not_found' using errcode = '22023';
  end if;
  if p_blocked then
    insert into chat.message_blocks(blocker_id, blocked_id) values (me.id, p_user) on conflict do nothing;
  else
    delete from chat.message_blocks where blocker_id = me.id and blocked_id = p_user;
  end if;
end;
$$;

create function public.chat_report(p_conversation uuid, p_message uuid, p_category text, p_details text default null)
returns uuid
language plpgsql security definer set search_path to '' as $$
declare
  me public.profiles%rowtype := chat_private.member();
  c chat.conversations := chat_private.party(p_conversation, me.id);
  other uuid := case when me.id = c.guest_id then c.listener_id else c.guest_id end;
  snapshot text;
  rid uuid;
begin
  if p_category is null or not (p_category = any (array['sexual_content', 'harassment', 'blackmail', 'fraud',
      'unauthorized_recording', 'illegal_activity', 'contact_sharing', 'other'])) then
    raise exception 'chat_unknown_category' using errcode = '22023';
  end if;
  if p_category = 'other' and nullif(btrim(p_details), '') is null then
    raise exception 'chat_details_required' using errcode = '22023';
  end if;
  if p_message is not null then
    select body into snapshot from chat.messages where id = p_message and conversation_id = c.id and sender_id = other;
    if not found then raise exception 'chat_message_not_found' using errcode = '22023'; end if;
  end if;
  if exists (select 1 from chat.reports where reporter_id = me.id and reported_id = other
             and created_at > chat_private.now() - interval '24 hours'
             and message_id is not distinct from p_message) then
    raise exception 'chat_already_reported' using errcode = '23505';
  end if;
  insert into chat.reports(reporter_id, reported_id, conversation_id, message_id, message_body, category, details, created_at)
    values (me.id, other, c.id, p_message, snapshot, p_category, nullif(left(btrim(p_details), 1000), ''), chat_private.now())
    returning id into rid;
  return rid;
end;
$$;

-- Admin RPCs ------------------------------------------------------------------------------------

create function public.admin_chat_settings() returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare
  s chat.settings := chat_private.settings();
  flag_on boolean := false;
begin
  perform admin_core.require('rates.read');
  if to_regclass('growth.feature_flags') is not null then
    execute 'select coalesce((select enabled and not kill_switch from growth.feature_flags where key = $1), false)'
      into flag_on using 'chat.paid_messages';
  end if;
  return jsonb_build_object('guestPricePaisa', s.guest_price_paisa, 'listenerPricePaisa', s.listener_price_paisa,
    'listenerFreePerDay', s.listener_free_per_day, 'maxWords', s.max_words, 'suspensionDays', s.suspension_days,
    'warnFirst', s.warn_first, 'updatedAt', s.updated_at,
    'flagOn', flag_on);
end;
$$;

-- NULL keeps the current value. Prices and free count are money settings: rates.manage + reason + audit.
create function public.admin_chat_set_settings(
  p_guest_price_paisa integer, p_listener_price_paisa integer, p_listener_free_per_day integer,
  p_max_words integer, p_suspension_days integer, p_warn_first boolean, p_reason text
) returns void
language plpgsql security definer set search_path to '' as $$
declare
  actor uuid := admin_core.require('rates.manage');
  why text := nullif(btrim(p_reason), '');
  before chat.settings;
  after chat.settings;
begin
  if why is null or char_length(why) < 5 then raise exception 'Reason required' using errcode = '22023'; end if;
  select * into before from chat.settings where id for update;
  update chat.settings set
    guest_price_paisa = coalesce(p_guest_price_paisa, guest_price_paisa),
    listener_price_paisa = coalesce(p_listener_price_paisa, listener_price_paisa),
    listener_free_per_day = coalesce(p_listener_free_per_day, listener_free_per_day),
    max_words = coalesce(p_max_words, max_words),
    suspension_days = coalesce(p_suspension_days, suspension_days),
    warn_first = coalesce(p_warn_first, warn_first),
    updated_by = actor, updated_at = now()
  where id returning * into after;
  perform admin_core.write_audit(actor, 'chat.settings', 'chat_settings', 'chat', why,
    to_jsonb(before) - 'updated_by' - 'updated_at', to_jsonb(after) - 'updated_by' - 'updated_at', 'rpc');
end;
$$;

create function public.admin_chat_summary() returns jsonb
language plpgsql stable security definer set search_path to '' as $$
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
end;
$$;

create function public.admin_chat_reports(p_status text default 'open', p_limit integer default 100)
returns table(id uuid, created_at timestamptz, category text, details text, message_body text,
              reporter_id uuid, reporter_name text, reported_id uuid, reported_name text, reported_role text,
              status text, review_note text, reviewed_at timestamptz, reported_violations integer,
              reported_suspended_until timestamptz)
language plpgsql stable security definer set search_path to '' as $$
begin
  perform admin_core.require('users.read');
  if p_status not in ('open', 'actioned', 'dismissed', 'all') then raise exception 'Unknown status' using errcode = '22023'; end if;
  return query
    select r.id, r.created_at, r.category, r.details, r.message_body, r.reporter_id, rp.nickname, r.reported_id,
           tp.nickname, tp.role, r.status, r.review_note, r.reviewed_at,
           (select count(*)::integer from chat.violations v where v.user_id = r.reported_id),
           chat_private.suspended_until(r.reported_id)
    from chat.reports r
    left join public.profiles rp on rp.id = r.reporter_id
    left join public.profiles tp on tp.id = r.reported_id
    where p_status = 'all' or r.status = p_status
    order by r.created_at desc
    limit least(greatest(coalesce(p_limit, 100), 1), 500);
end;
$$;

create function public.admin_chat_review_report(p_report uuid, p_status text, p_reason text) returns void
language plpgsql security definer set search_path to '' as $$
declare
  actor uuid := admin_core.require('users.manage');
  why text := nullif(btrim(p_reason), '');
  old text;
begin
  if why is null or char_length(why) < 5 then raise exception 'Reason required' using errcode = '22023'; end if;
  if p_status not in ('actioned', 'dismissed') then raise exception 'Unknown status' using errcode = '22023'; end if;
  select status into old from chat.reports where id = p_report for update;
  if not found then raise exception 'Report not found' using errcode = '22023'; end if;
  update chat.reports set status = p_status, review_note = why, reviewed_by = actor, reviewed_at = now() where id = p_report;
  perform admin_core.write_audit(actor, 'chat.report_review', 'chat_report', p_report::text, why,
    jsonb_build_object('status', old), jsonb_build_object('status', p_status), 'rpc');
end;
$$;

create function public.admin_chat_violations(p_limit integer default 100)
returns table(id bigint, created_at timestamptz, user_id uuid, nickname text, role text, kind text, body text, outcome text)
language plpgsql stable security definer set search_path to '' as $$
begin
  perform admin_core.require('users.read');
  return query
    select v.id, v.created_at, v.user_id, p.nickname, p.role, v.kind, v.body, v.outcome
    from chat.violations v left join public.profiles p on p.id = v.user_id
    order by v.created_at desc limit least(greatest(coalesce(p_limit, 100), 1), 500);
end;
$$;

create function public.admin_chat_suspensions(p_active_only boolean default true)
returns table(id bigint, user_id uuid, nickname text, role text, starts_at timestamptz, ends_at timestamptz,
              reason text, automatic boolean, lifted_at timestamptz, lift_reason text)
language plpgsql stable security definer set search_path to '' as $$
begin
  perform admin_core.require('users.read');
  return query
    select s.id, s.user_id, p.nickname, p.role, s.starts_at, s.ends_at, s.reason, s.created_by is null, s.lifted_at, s.lift_reason
    from chat.suspensions s left join public.profiles p on p.id = s.user_id
    where not coalesce(p_active_only, true) or (s.lifted_at is null and s.ends_at > now())
    order by s.starts_at desc limit 300;
end;
$$;

create function public.admin_chat_suspend(p_user uuid, p_days integer, p_reason text) returns bigint
language plpgsql security definer set search_path to '' as $$
declare
  actor uuid := admin_core.require('users.manage');
  why text := nullif(btrim(p_reason), '');
  sid bigint;
begin
  if why is null or char_length(why) < 5 then raise exception 'Reason required' using errcode = '22023'; end if;
  if p_days is null or p_days not between 1 and 365 then raise exception 'Days 1-365' using errcode = '22023'; end if;
  if not exists (select 1 from public.profiles where id = p_user and role in ('a', 'b')) then
    raise exception 'User not found' using errcode = '22023';
  end if;
  insert into chat.suspensions(user_id, starts_at, ends_at, reason, created_by)
    values (p_user, chat_private.now(), chat_private.now() + make_interval(days => p_days), why, actor) returning id into sid;
  perform admin_core.write_audit(actor, 'chat.suspend', 'user', p_user::text, why, null, jsonb_build_object('days', p_days), 'rpc');
  return sid;
end;
$$;

-- Lifts every active chat suspension of this person.
create function public.admin_chat_lift_suspension(p_user uuid, p_reason text) returns integer
language plpgsql security definer set search_path to '' as $$
declare
  actor uuid := admin_core.require('users.manage');
  why text := nullif(btrim(p_reason), '');
  n integer;
begin
  if why is null or char_length(why) < 5 then raise exception 'Reason required' using errcode = '22023'; end if;
  update chat.suspensions set lifted_at = now(), lifted_by = actor, lift_reason = why
    where user_id = p_user and lifted_at is null and ends_at > chat_private.now();
  get diagnostics n = row_count;
  if n = 0 then raise exception 'No active chat suspension' using errcode = '22023'; end if;
  perform admin_core.write_audit(actor, 'chat.lift_suspension', 'user', p_user::text, why, null, jsonb_build_object('lifted', n), 'rpc');
  return n;
end;
$$;

-- Grants ----------------------------------------------------------------------------------------

revoke all on all tables in schema chat from public, anon, authenticated;
revoke all on all functions in schema chat_private from public, anon, authenticated;
-- Realtime + row security: the two people read their own conversation and its messages, nothing else.
grant usage on schema chat to authenticated;
grant select on chat.conversations, chat.messages to authenticated;

do $$
declare
  fn text;
begin
  foreach fn in array array[
    'public.chat_status()', 'public.chat_contacts()', 'public.chat_knock(uuid)', 'public.chat_respond(uuid, boolean)',
    'public.chat_close(uuid)', 'public.chat_send(uuid, uuid, text)', 'public.chat_my_conversations()',
    'public.chat_messages(uuid, timestamptz, integer)', 'public.chat_mark_read(uuid)',
    'public.chat_set_message_block(uuid, boolean)', 'public.chat_report(uuid, uuid, text, text)',
    'public.admin_chat_settings()',
    'public.admin_chat_set_settings(integer, integer, integer, integer, integer, boolean, text)',
    'public.admin_chat_summary()', 'public.admin_chat_reports(text, integer)',
    'public.admin_chat_review_report(uuid, text, text)', 'public.admin_chat_violations(integer)',
    'public.admin_chat_suspensions(boolean)', 'public.admin_chat_suspend(uuid, integer, text)',
    'public.admin_chat_lift_suspension(uuid, text)'
  ] loop
    execute format('revoke all on function %s from public, anon', fn);
    execute format('grant execute on function %s to authenticated', fn);
  end loop;
end;
$$;

-- Realtime publication (exists on Supabase; not in the local test database).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table chat.conversations, chat.messages;
  end if;
end;
$$;
