-- Call summary in the live chat, sent automatically after every call that really connected.
-- Listener: type, seconds, own earning. Guest: type, minutes, own spend. Never the other side's money, name or number.
-- Server only (no app update). Touches NO amount, balance, status or ledger: it only READS cash_ledger / settlements
-- and INSERTS one system message (support_messages, sender_id null, kind 'message', source_key 'call_summary:...').
-- Sources: public.cash_dispatches going to state 'closed' with media_at set (normal random calls, free-offer calls,
-- Full Friendly Session) and booking.settlements (booking sessions with connected_seconds > 0). Admin calls use
-- neither table, so they never get a summary. Nothing is sent for past calls (triggers fire only for new closes).
-- Exactly once: the close transition (state -> 'closed') and the settlement INSERT happen once; source_key is UNIQUE
-- and the insert is ON CONFLICT DO NOTHING. Any failure inside the summary is swallowed: call end and money are never blocked.
-- Admin side: a summary must NOT push the admin phone, must NOT mark the thread unread/awaiting for admin and must NOT
-- move the admin inbox (admin_push.on_support_message, support_private.track_support_unread, admin_support_inbox changed
-- to ignore source_key 'call_summary:%'). The admin still sees them inside the user's own thread (admin_app_thread).
-- The user's own badge/web push work as usual. Rollback: 51_call_summary_chat_rollback.sql

-- 1) money text helper: 250 paisa -> '2.5', 500 -> '5', 0 -> '0'
create or replace function support_private.call_summary_taka(p_paisa bigint) returns text
language sql immutable set search_path = '' as $$
  select case when greatest(coalesce(p_paisa, 0), 0) % 100 = 0 then (greatest(coalesce(p_paisa, 0), 0) / 100)::text
              else trim(trailing '0' from ((greatest(coalesce(p_paisa, 0), 0)::numeric) / 100)::numeric(14, 2)::text) end;
$$;

-- 2) one message insert; any error is swallowed (own sub-transaction). Does not touch last_message_at.
create or replace function support_private.call_summary_send(p_user uuid, p_key text, p_body text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_user is null then return; end if;
  begin
    insert into public.support_threads(user_id, nickname)
      select id, nickname from public.profiles where id = p_user and role in ('a', 'b')
      on conflict (user_id) do nothing;
    insert into public.support_messages(user_id, sender_id, kind, body, source_key)
      values (p_user, null, 'message', p_body, p_key) on conflict (source_key) do nothing;
  exception when others then
    null;
  end;
end $$;

-- 3) normal / free-offer / Full Friendly calls: fires when the dispatch becomes closed and media had connected.
create or replace function support_private.call_summary_dispatch() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  secs integer; spent bigint; earned bigint; kind_label text;
begin
  begin
    secs := greatest(0, floor(extract(epoch from
      least(coalesce(new.closed_at, now()), coalesce(new.stop_at, coalesce(new.closed_at, now()))) - new.media_at))::integer);
    if new.fs_session_id is not null and new.fs_seconds is not null then secs := least(secs, new.fs_seconds); end if;
    select greatest(0, -coalesce(sum(paisa) filter (where user_id = new.caller_id and kind in ('charge', 'refund')), 0)),
           greatest(0, coalesce(sum(paisa) filter (where user_id = new.listener_id and kind = 'earning'), 0))
      into spent, earned from public.cash_ledger where source = new.id;
    kind_label := case when new.fs_session_id is not null then 'ফুল ফ্রেন্ডলি সেশন'
                       when new.media = 'video' then 'ভিডিও কল' else 'অডিও কল' end;
    perform support_private.call_summary_send(new.listener_id, 'call_summary:' || new.id::text || ':listener',
      E'কল শেষ হয়েছে\nধরন: ' || kind_label || E'\nসময়: ' || secs || E' সেকেন্ড\nআপনার আয়: ৳' || support_private.call_summary_taka(earned));
    perform support_private.call_summary_send(new.caller_id, 'call_summary:' || new.id::text || ':guest',
      E'কল শেষ হয়েছে\nধরন: ' || kind_label || E'\nসময়: ' || ((secs + 59) / 60) || E' মিনিট\nআপনার খরচ: ৳' || support_private.call_summary_taka(spent));
  exception when others then
    null;
  end;
  return null;
end $$;

drop trigger if exists call_summary_dispatch on public.cash_dispatches;
create trigger call_summary_dispatch after update of state on public.cash_dispatches
  for each row when (old.state is distinct from 'closed' and new.state = 'closed' and new.media_at is not null)
  execute function support_private.call_summary_dispatch();

-- 4) booking sessions: fires on the settlement row (written once per booking, after all ledger posts).
create or replace function support_private.call_summary_booking() returns trigger
language plpgsql security definer set search_path = '' as $$
declare m text; kind_label text;
begin
  begin
    if coalesce(new.connected_seconds, 0) <= 0 or new.outcome <> 'completed' then return null; end if;
    select media into m from booking.bookings where id = new.booking_id;
    kind_label := case when m = 'video' then 'বুকিং ভিডিও কল' else 'বুকিং অডিও কল' end;
    perform support_private.call_summary_send(new.listener_id, 'call_summary:booking:' || new.booking_id::text || ':listener',
      E'কল শেষ হয়েছে\nধরন: ' || kind_label || E'\nসময়: ' || new.connected_seconds || E' সেকেন্ড\nআপনার আয়: ৳' || support_private.call_summary_taka(new.listener_earning_paisa));
    perform support_private.call_summary_send(new.guest_id, 'call_summary:booking:' || new.booking_id::text || ':guest',
      E'কল শেষ হয়েছে\nধরন: ' || kind_label || E'\nসময়: ' || ((new.connected_seconds + 59) / 60) || E' মিনিট\nআপনার খরচ: ৳' || support_private.call_summary_taka(new.guest_charge_paisa));
  exception when others then
    null;
  end;
  return null;
end $$;

drop trigger if exists call_summary_booking on booking.settlements;
create trigger call_summary_booking after insert on booking.settlements
  for each row execute function support_private.call_summary_booking();

-- 5) admin must not be pushed / marked unread for these (rest of each function is the live definition, unchanged).
create or replace function admin_push.on_support_message() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.source_key like 'call\_summary:%' then return new; end if;
  if new.sender_id is null or new.sender_id = new.user_id then
    perform admin_push.send('support.manage', 'admin_support', new.user_id::text, 'নতুন মেসেজ',
      coalesce((select nickname from public.profiles where id = new.user_id), 'ব্যবহারকারী'));
  end if;
  return new;
exception when others then return new;
end $$;

create or replace function support_private.track_support_unread() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.support_threads t set
    admin_incoming_at = greatest(t.admin_incoming_at, case when (new.sender_id is null or new.sender_id = new.user_id)
      and coalesce(new.source_key, '') not like 'call\_summary:%' then new.created_at end),
    user_incoming_at = greatest(t.user_incoming_at, case when new.sender_id is distinct from new.user_id then new.created_at end)
  where t.user_id = new.user_id;
  return new;
end;
$$;

-- 6) admin inbox: summaries do not count as latest message (no reorder / preview), nor as unread.
create or replace function public.admin_support_inbox(p_search text, p_role text, p_status text, p_kind text, p_offset integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  perform admin_core.require('support.manage');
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
      from public.support_messages m where m.user_id = t.user_id and coalesce(m.source_key, '') not like 'call\_summary:%'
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
        and coalesce(m.source_key, '') not like 'call\_summary:%'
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
