-- 93: admin -> user messages: no length limit + photo/video (inbox message, live message, 1:1 support chat, temporary payment message),
--     delete any support message, and "who has seen it" (support chat, inbox/live sends, group chat). Replaces the first draft of 93.
-- Guest/Listener limits are not touched. Files live in R2 (link names only here), keys start with "s-" and are private:
-- the Worker only gives a short-lived link to the user the message belongs to (or an admin), see support_media_allowed.
-- Old app versions keep working: they show the placeholder text ("📷 ছবি" / "🎬 ভিডিও") plus the caption.
-- Safe to run more than once. Rollback: 93_admin_message_media_rollback.sql
begin;

-- 1. columns (apps may read them) ------------------------------------------------------------------------
alter table public.support_messages
  add column if not exists media_kind text,
  add column if not exists media_key text,
  add column if not exists media_thumb text,
  add column if not exists media_w integer,
  add column if not exists media_h integer;
alter table public.support_messages drop constraint if exists support_messages_media_check;
alter table public.support_messages add constraint support_messages_media_check check (
  media_kind is null or (
    media_kind in ('image','video')
    and media_key ~ '^s-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|mp4)$'
    and (media_thumb is null or media_thumb ~ '^s-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-t\.jpg$')
  )) not valid;
grant select (media_kind, media_key, media_thumb, media_w, media_h) on public.support_messages to authenticated;

-- 2. helpers ------------------------------------------------------------------------------------------------
create or replace function support_private.media_text(p_body text, p_kind text)
returns text language sql immutable set search_path = '' as $$
  select coalesce(nullif(btrim(p_body), ''), case p_kind when 'image' then '📷 ছবি' when 'video' then '🎬 ভিডিও' end)
$$;

create or replace function support_private.post_media(
  p_user_id uuid, p_sender_id uuid, p_kind text, p_body text, p_source_key text,
  p_media_kind text, p_media_key text, p_media_thumb text, p_media_w integer, p_media_h integer)
returns void language plpgsql set search_path = '' as $$
declare message_time timestamptz := clock_timestamp();
begin
  insert into public.support_threads (user_id, nickname)
    select id, nickname from public.profiles where id = p_user_id and role in ('a','b')
    on conflict (user_id) do nothing;
  insert into public.support_messages (user_id, sender_id, kind, body, source_key, created_at, media_kind, media_key, media_thumb, media_w, media_h)
    values (p_user_id, p_sender_id, p_kind, p_body, p_source_key, message_time, p_media_kind, p_media_key, p_media_thumb, p_media_w, p_media_h)
    on conflict (source_key) do nothing;
  if found then
    update public.support_threads t set last_message_at = greatest(t.last_message_at, message_time) where t.user_id = p_user_id;
  end if;
end $$;
revoke all on function support_private.post_media(uuid, uuid, text, text, text, text, text, text, integer, integer) from public, anon, authenticated;

-- 3. inbox message to all Guests / all Listeners ---------------------------------------------------------
drop function if exists public.admin_group_message_checked(text, uuid, text, integer);
drop function if exists public.admin_group_message(text, uuid, text, integer);

create or replace function public.admin_group_message(p_group text, p_id uuid default null, p_body text default null, p_expected integer default null,
  p_media_kind text default null, p_media_key text default null, p_media_thumb text default null, p_media_w integer default null, p_media_h integer default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  body text := support_private.media_text(p_body, p_media_kind);
  recipients uuid[];
  recipient uuid;
  prior support_private.group_messages%rowtype;
begin
  perform admin_core.require('notices.manage');
  if actor is null or public.is_admin() is distinct from true then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
  if p_group is null or p_group not in ('a','b') then raise exception 'Invalid group' using errcode = '22023'; end if;
  if p_id is null then
    return (select count(*)::integer from public.profiles p where p.role = p_group and not support_private.is_blocked(p.id));
  end if;
  if body is null or char_length(body) < 1 or p_expected is null or p_expected < 1
     or (p_media_kind is not null and (p_media_kind not in ('image','video') or p_media_key is null)) then
    raise exception 'Invalid message' using errcode = '22023';
  end if;
  insert into support_private.group_messages(id, actor_id, audience, body_hash)
    values (p_id, actor, p_group, md5(body || coalesce(p_media_key, ''))) on conflict (id) do nothing;
  if not found then
    select * into strict prior from support_private.group_messages where id = p_id;
    if prior.actor_id <> actor or prior.audience <> p_group or prior.body_hash <> md5(body || coalesce(p_media_key, '')) then
      raise exception 'Request ID already used' using errcode = '22023';
    end if;
    return prior.recipient_count;
  end if;
  select array(select p.id from public.profiles p where p.role = p_group and not support_private.is_blocked(p.id) order by p.id) into recipients;
  if cardinality(recipients) <> p_expected then
    raise exception 'Recipient count changed' using errcode = 'P0001';
  end if;
  foreach recipient in array recipients loop
    perform support_private.post_media(recipient, actor, 'message', body, 'group-message:' || p_id::text || ':' || recipient::text,
      p_media_kind, p_media_key, p_media_thumb, p_media_w, p_media_h);
  end loop;
  update support_private.group_messages set recipient_count = cardinality(recipients) where id = p_id;
  return cardinality(recipients);
end $$;

create or replace function public.admin_group_message_checked(p_group text, p_id uuid, p_body text, p_expected integer,
  p_media_kind text default null, p_media_key text default null, p_media_thumb text default null, p_media_w integer default null, p_media_h integer default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := admin_core.require('notices.manage');
  sent integer;
begin
  sent := public.admin_group_message(p_group, p_id, p_body, p_expected, p_media_kind, p_media_key, p_media_thumb, p_media_w, p_media_h);
  if p_id is not null and (p_body is not null or p_media_kind is not null) then
    perform admin_core.write_audit(actor, 'notice.group_message', 'group', p_group, 'group message',
      null, jsonb_build_object('request_id', p_id, 'recipients', sent, 'chars', char_length(coalesce(p_body, '')), 'media', p_media_kind), 'rpc');
  end if;
  return sent;
end $$;

-- 4. live message (everyone online now) --------------------------------------------------------------------
drop function if exists public.admin_live_message_checked(text, uuid, text, integer);
create or replace function public.admin_live_message_checked(p_group text, p_id uuid, p_body text, p_expected integer,
  p_media_kind text default null, p_media_key text default null, p_media_thumb text default null, p_media_w integer default null, p_media_h integer default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := admin_core.require('notices.manage');
  body text := support_private.media_text(p_body, p_media_kind);
  aud text := 'live_' || p_group;
  recipients uuid[];
  recipient uuid;
  prior support_private.group_messages%rowtype;
begin
  if p_group is null or p_group not in ('a','b','all') then raise exception 'Invalid group' using errcode = '22023'; end if;
  select array(
    select p.id from public.profiles p
      left join public.presence s on s.user_id = p.id
      where ((p.role = 'a' and native_push.presence_online(p.id))
             or (p.role = 'b' and s.is_online and support_private.presence_reachable(p.id, s.last_seen)))
        and (p_group = 'all' or p.role = p_group)
        and not support_private.is_blocked(p.id)
      order by p.id) into recipients;
  if p_id is null then return cardinality(recipients); end if;
  if body is null or char_length(body) < 1
     or (p_media_kind is not null and (p_media_kind not in ('image','video') or p_media_key is null)) then
    raise exception 'Invalid message' using errcode = '22023';
  end if;
  if cardinality(recipients) < 1 and not exists (select 1 from support_private.group_messages where id = p_id) then
    raise exception 'No live users' using errcode = 'P0001';
  end if;
  insert into support_private.group_messages(id, actor_id, audience, body_hash)
    values (p_id, actor, aud, md5(body || coalesce(p_media_key, ''))) on conflict (id) do nothing;
  if not found then
    select * into strict prior from support_private.group_messages where id = p_id;
    if prior.actor_id <> actor or prior.audience <> aud or prior.body_hash <> md5(body || coalesce(p_media_key, '')) then
      raise exception 'Request ID already used' using errcode = '22023';
    end if;
    return prior.recipient_count;
  end if;
  foreach recipient in array recipients loop
    perform support_private.post_media(recipient, actor, 'message', body, 'group-message:' || p_id::text || ':' || recipient::text,
      p_media_kind, p_media_key, p_media_thumb, p_media_w, p_media_h);
  end loop;
  update support_private.group_messages set recipient_count = cardinality(recipients) where id = p_id;
  perform admin_core.write_audit(actor, 'notice.live_message', 'group', aud, 'live message',
    null, jsonb_build_object('request_id', p_id, 'recipients', cardinality(recipients), 'chars', char_length(body), 'media', p_media_kind), 'rpc');
  return cardinality(recipients);
end $$;

-- 5. temporary payment message to one Guest -------------------------------------------------------------------
drop function if exists public.admin_send_temporary_payment_message(uuid, text, integer);
create or replace function public.admin_send_temporary_payment_message(p_user_id uuid, p_body text, p_minutes integer,
  p_media_kind text default null, p_media_key text default null, p_media_thumb text default null, p_media_w integer default null, p_media_h integer default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := admin_core.require('payouts.manage');
  message_body text := support_private.media_text(p_body, p_media_kind);
  sent_at timestamptz;
begin
  if p_minutes is null or p_minutes not in (1,2,5) or message_body is null or length(message_body) < 1
     or (p_media_kind is not null and (p_media_kind not in ('image','video') or p_media_key is null)) then
    raise exception 'Invalid temporary payment message' using errcode='22023';
  end if;
  perform 1 from public.profiles where id=p_user_id and role='a' for share;
  if not found then raise exception 'Guest required' using errcode='22023'; end if;
  insert into public.support_threads(user_id,nickname)
    select id,nickname from public.profiles where id=p_user_id
    on conflict (user_id) do nothing;
  perform 1 from public.support_threads where user_id=p_user_id for update;
  if not found then raise exception 'User not found'; end if;
  sent_at := clock_timestamp();
  insert into public.support_messages(user_id,sender_id,kind,body,created_at,expires_at,media_kind,media_key,media_thumb,media_w,media_h)
    values(p_user_id,actor,'message',message_body,sent_at,sent_at+make_interval(mins=>p_minutes),p_media_kind,p_media_key,p_media_thumb,p_media_w,p_media_h);
  update public.support_threads set last_message_at=greatest(last_message_at,sent_at) where user_id=p_user_id;
end $$;

-- 6. 1:1 support chat: admin photo/video (text keeps using send_support_message, already without a limit) ------------
create or replace function public.admin_send_support_media(p_id uuid, p_user_id uuid, p_body text, p_media_kind text, p_media_key text,
  p_media_thumb text default null, p_media_w integer default null, p_media_h integer default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  message_body text := support_private.media_text(p_body, p_media_kind);
begin
  if actor is null or not (public.admin_can('support.manage') and public.admin_menu_edit('support')) then
    raise exception 'Support access required' using errcode = '42501';
  end if;
  perform admin_core.require('support.manage');
  if p_id is null or p_media_kind not in ('image','video') or p_media_key is null or message_body is null then
    raise exception 'Invalid support message';
  end if;
  insert into public.support_threads (user_id, nickname)
    select id, nickname from public.profiles where id = p_user_id and role in ('a','b')
    on conflict (user_id) do nothing;
  perform 1 from public.support_threads where user_id = p_user_id for update;
  if not found then raise exception 'User not found'; end if;
  perform support_private.post_media(p_user_id, actor, 'message', message_body, 'support-media:' || p_id::text,
    p_media_kind, p_media_key, p_media_thumb, p_media_w, p_media_h);
end $$;

-- 7. gate + private link check (used by the media Worker) -------------------------------------------------------
create or replace function public.admin_message_media_gate()
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare perm text;
begin
  perm := case
    when public.admin_can('notices.manage') then 'notices.manage'
    when public.admin_can('support.manage') then 'support.manage'
    when public.admin_can('payouts.manage') then 'payouts.manage'
    else 'settings.manage' end;
  perform admin_core.require(perm);
  return true;
end $$;

-- true only for the user the message belongs to, or an admin who may read support chats; expired temporary messages no
create or replace function public.support_media_allowed(p_key text)
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists (
    select 1 from public.support_messages m
    where (m.media_key = p_key or m.media_thumb = p_key)
      and (m.expires_at is null or m.expires_at > statement_timestamp())
      and (m.user_id = auth.uid() or public.admin_can('support.manage')))
$$;

create or replace function public.support_media_base()
returns text language sql stable security definer set search_path = '' as $$
  select media_base from chat.story_settings limit 1
$$;

insert into admin_core.menu_map (fn, menu, is_write, need_perm) values
  ('admin_send_support_media', 'support', true, false),
  ('admin_message_media_gate', 'appchat', true, false),
  ('admin_message_media_gate', 'broadcast', true, false),
  ('admin_message_media_gate', 'support', true, false),
  ('admin_message_media_gate', 'wallet', true, false),
  ('admin_message_media_gate', 'groupchat', true, false)
on conflict do nothing;

revoke all on function
  public.admin_group_message(text, uuid, text, integer, text, text, text, integer, integer),
  public.admin_group_message_checked(text, uuid, text, integer, text, text, text, integer, integer),
  public.admin_live_message_checked(text, uuid, text, integer, text, text, text, integer, integer),
  public.admin_send_temporary_payment_message(uuid, text, integer, text, text, text, integer, integer),
  public.admin_send_support_media(uuid, uuid, text, text, text, text, integer, integer),
  public.admin_message_media_gate(), public.support_media_allowed(text), public.support_media_base()
  from public, anon;
grant execute on function
  public.admin_group_message(text, uuid, text, integer, text, text, text, integer, integer),
  public.admin_group_message_checked(text, uuid, text, integer, text, text, text, integer, integer),
  public.admin_live_message_checked(text, uuid, text, integer, text, text, text, integer, integer),
  public.admin_send_temporary_payment_message(uuid, text, integer, text, text, text, integer, integer),
  public.admin_send_support_media(uuid, uuid, text, text, text, text, integer, integer),
  public.admin_message_media_gate(), public.support_media_allowed(text), public.support_media_base()
  to authenticated;

-- 8. admin can delete any message in a support chat (only the chat row; money/withdrawal records are never touched) -------
create or replace function public.admin_support_delete_message(p_user uuid, p_message uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := admin_core.require('support.manage');
  m public.support_messages%rowtype;
begin
  delete from public.support_messages where id = p_message and user_id = p_user returning * into m;
  if not found then return '[]'::jsonb; end if;
  perform admin_core.write_audit(actor, 'support.delete_message', 'profile', p_user::text, 'Admin deleted a support chat message',
    jsonb_build_object('message_id', m.id, 'sender', m.sender_id, 'kind', m.kind, 'sent_at', m.created_at, 'text', left(m.body, 200), 'media', m.media_kind),
    '{}'::jsonb, 'rpc');
  return coalesce((select jsonb_agg(k) from unnest(array[m.media_key, m.media_thumb]) k where k is not null), '[]'::jsonb);
end $$;
insert into admin_core.menu_map (fn, menu, is_write, need_perm) values ('admin_support_delete_message', 'support', true, false) on conflict do nothing;
revoke all on function public.admin_support_delete_message(uuid, uuid) from public, anon;
grant execute on function public.admin_support_delete_message(uuid, uuid) to authenticated;

-- 9. who has seen it ---------------------------------------------------------------------------------------------------
-- 1:1 support / inbox / live / payment messages: one write when the user opens the chat (existing mark_support_read, old apps too).
alter table public.support_messages add column if not exists seen_at timestamptz;
grant select (seen_at) on public.support_messages to authenticated;
create index if not exists support_messages_group_idx on public.support_messages ((split_part(source_key, ':', 2))) where source_key like 'group-message:%';

create or replace function public.mark_support_read(p_user uuid, p_message uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  cutoff timestamptz;
  prev timestamptz;
begin
  if actor is null or (actor is distinct from p_user and public.admin_can('support.manage') is distinct from true) then
    raise exception 'Support access required' using errcode = '42501';
  end if;
  select created_at into cutoff from public.support_messages where id = p_message and user_id = p_user;
  if not found then return; end if;
  if actor = p_user then
    -- the time the user had seen the chat up to before this open (locked, so two opens cannot both stamp the same messages)
    select user_seen_at into prev from public.support_threads where user_id = p_user for update;
    update public.support_threads set user_seen_at = cutoff where user_id = p_user and (user_seen_at is null or user_seen_at < cutoff);
    -- only messages that arrived after the previous open (never the old history); if there was no previous open: at most the last 30 days
    update public.support_messages set seen_at = clock_timestamp()
      where user_id = p_user and seen_at is null and sender_id is distinct from p_user
        and created_at <= cutoff and created_at > greatest(coalesce(prev, '-infinity'::timestamptz), now() - interval '30 days');
  else
    update public.support_threads set admin_seen_at = cutoff where user_id = p_user and (admin_seen_at is null or admin_seen_at < cutoff);
  end if;
end $$;

-- last inbox/live sends with how many have seen them (messages older than this update count as seen when the user had opened the chat later, without a time)
create or replace function public.admin_group_message_history(p_live boolean default false)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform admin_core.require('notices.manage');
  return coalesce((select jsonb_agg(row_data order by sent_at desc) from (
    select g.created_at as sent_at, jsonb_build_object(
      'id', g.id, 'audience', g.audience, 'sent_at', g.created_at, 'recipients', coalesce(g.recipient_count, 0),
      'seen', (select count(*) from public.support_messages m left join public.support_threads t on t.user_id = m.user_id
               where split_part(m.source_key, ':', 2) = g.id::text and m.source_key like 'group-message:%'
                 and (m.seen_at is not null or t.user_seen_at >= m.created_at)),
      'body', (select left(m.body, 120) from public.support_messages m where split_part(m.source_key, ':', 2) = g.id::text and m.source_key like 'group-message:%' limit 1),
      'media', (select m.media_kind from public.support_messages m where split_part(m.source_key, ':', 2) = g.id::text and m.source_key like 'group-message:%' limit 1)
    ) as row_data
    from support_private.group_messages g
    where (left(g.audience, 5) = 'live_') = p_live
    order by g.created_at desc limit 15
  ) s), '[]'::jsonb);
end $$;

create or replace function public.admin_group_message_seen(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare res jsonb;
begin
  perform admin_core.require('notices.manage');
  with r as (
    select m.user_id, m.seen_at, (m.seen_at is not null or t.user_seen_at >= m.created_at) as seen
    from public.support_messages m left join public.support_threads t on t.user_id = m.user_id
    where split_part(m.source_key, ':', 2) = p_id::text and m.source_key like 'group-message:%')
  select jsonb_build_object(
    'seen_total', (select count(*) from r where seen),
    'not_seen_total', (select count(*) from r where not seen),
    'seen', coalesce((select jsonb_agg(jsonb_build_object('name', p.nickname, 'role', p.role, 'at', x.seen_at) order by x.seen_at nulls last, p.nickname)
              from (select * from r where seen order by seen_at nulls last limit 300) x join public.profiles p on p.id = x.user_id), '[]'::jsonb),
    'not_seen', coalesce((select jsonb_agg(jsonb_build_object('name', p.nickname, 'role', p.role) order by p.nickname)
              from (select * from r where not seen limit 300) x join public.profiles p on p.id = x.user_id), '[]'::jsonb))
  into res;
  return res;
end $$;

-- group chat: the app tells the server once when the user opens the group and there is a newer message than last time
create table if not exists chat.story_seen_log (
  user_id uuid not null, seen_upto timestamptz not null, seen_at timestamptz not null default now());
create index if not exists story_seen_log_user on chat.story_seen_log (user_id, seen_at desc);
create index if not exists story_seen_log_upto on chat.story_seen_log (seen_upto, seen_at);
alter table chat.story_seen_log enable row level security;
revoke all on chat.story_seen_log from public, anon, authenticated;

create or replace function public.story_mark_seen(p_upto timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null or p_upto is null or p_upto > now() + interval '1 minute' then return; end if;
  if exists (select 1 from chat.story_seen_log where user_id = me and seen_upto >= p_upto) then return; end if;
  insert into chat.story_seen_log (user_id, seen_upto) values (me, p_upto);
  delete from chat.story_seen_log where user_id = me and seen_at < now() - interval '8 days';
end $$;

-- who saw one group message and when (first time they opened the group after it was posted)
create or replace function public.admin_story_seen(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := admin_core.require('settings.manage');
  m chat.story_messages%rowtype;
begin
  select * into m from chat.story_messages where id = p_id;
  if not found then return jsonb_build_object('seen', '[]'::jsonb); end if;
  return jsonb_build_object('seen', coalesce((
    select jsonb_agg(jsonb_build_object('name', case when p.role = 'admin' then 'অ্যাডমিন' else p.nickname end, 'role', p.role, 'at', s.at) order by s.at)
    from (select distinct on (l.user_id) l.user_id, l.seen_at as at from chat.story_seen_log l
          where l.seen_upto >= date_trunc('milliseconds', m.sent_at) and l.seen_at >= m.sent_at and l.user_id <> m.sender
          order by l.user_id, l.seen_at limit 300) s
    join public.profiles p on p.id = s.user_id), '[]'::jsonb));
end $$;

insert into admin_core.menu_map (fn, menu, is_write, need_perm) values
  ('admin_story_seen', 'groupchat', false, false),
  ('admin_group_message_history', 'appchat', false, false),
  ('admin_group_message_history', 'broadcast', false, false),
  ('admin_group_message_seen', 'appchat', false, false),
  ('admin_group_message_seen', 'broadcast', false, false)
on conflict do nothing;
revoke all on function public.admin_group_message_history(boolean), public.admin_group_message_seen(uuid), public.story_mark_seen(timestamptz), public.admin_story_seen(uuid) from public, anon;
grant execute on function public.admin_group_message_history(boolean), public.admin_group_message_seen(uuid), public.story_mark_seen(timestamptz), public.admin_story_seen(uuid) to authenticated;
commit;
