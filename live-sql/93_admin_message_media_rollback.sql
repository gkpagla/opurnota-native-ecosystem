-- Rollback of 93: old functions (1000 limit, text only), media columns and helpers removed.
begin;
delete from admin_core.menu_map where fn in ('admin_story_seen', 'admin_group_message_history', 'admin_group_message_seen');
drop function if exists public.admin_story_seen(uuid);
drop function if exists public.story_mark_seen(timestamptz);
drop function if exists public.admin_group_message_seen(uuid);
drop function if exists public.admin_group_message_history(boolean);
drop table if exists chat.story_seen_log;
drop index if exists public.support_messages_group_idx;
create or replace function public.mark_support_read(p_user uuid, p_message uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  cutoff timestamptz;
begin
  if actor is null or (actor is distinct from p_user and public.admin_can('support.manage') is distinct from true) then
    raise exception 'Support access required' using errcode = '42501';
  end if;
  select created_at into cutoff from public.support_messages where id = p_message and user_id = p_user;
  if not found then return; end if;
  if actor = p_user then
    update public.support_threads set user_seen_at = cutoff where user_id = p_user and (user_seen_at is null or user_seen_at < cutoff);
  else
    update public.support_threads set admin_seen_at = cutoff where user_id = p_user and (admin_seen_at is null or admin_seen_at < cutoff);
  end if;
end $$;
delete from admin_core.menu_map where fn in ('admin_send_support_media', 'admin_message_media_gate', 'admin_support_delete_message');
drop function if exists public.admin_support_delete_message(uuid, uuid);
drop function if exists public.admin_send_support_media(uuid, uuid, text, text, text, text, integer, integer);
drop function if exists public.admin_message_media_gate();
drop function if exists public.support_media_allowed(text);
drop function if exists public.support_media_base();
drop function if exists public.admin_group_message_checked(text, uuid, text, integer, text, text, text, integer, integer);
drop function if exists public.admin_group_message(text, uuid, text, integer, text, text, text, integer, integer);
drop function if exists public.admin_live_message_checked(text, uuid, text, integer, text, text, text, integer, integer);
drop function if exists public.admin_send_temporary_payment_message(uuid, text, integer, text, text, text, integer, integer);

create or replace function public.admin_group_message(p_group text, p_id uuid default null, p_body text default null, p_expected integer default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  body text := btrim(p_body);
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
  if body is null or char_length(body) not between 1 and 1000 or p_expected is null or p_expected < 1 then
    raise exception 'Invalid message' using errcode = '22023';
  end if;
  insert into support_private.group_messages(id, actor_id, audience, body_hash)
    values (p_id, actor, p_group, md5(body)) on conflict (id) do nothing;
  if not found then
    select * into strict prior from support_private.group_messages where id = p_id;
    if prior.actor_id <> actor or prior.audience <> p_group or prior.body_hash <> md5(body) then
      raise exception 'Request ID already used' using errcode = '22023';
    end if;
    return prior.recipient_count;
  end if;
  select array(select p.id from public.profiles p where p.role = p_group and not support_private.is_blocked(p.id) order by p.id) into recipients;
  if cardinality(recipients) <> p_expected then
    raise exception 'Recipient count changed' using errcode = 'P0001';
  end if;
  foreach recipient in array recipients loop
    perform support_private.post(recipient, actor, 'message', body, 'group-message:' || p_id::text || ':' || recipient::text);
  end loop;
  update support_private.group_messages set recipient_count = cardinality(recipients) where id = p_id;
  return cardinality(recipients);
end $$;

create or replace function public.admin_group_message_checked(p_group text, p_id uuid, p_body text, p_expected integer)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := admin_core.require('notices.manage');
  sent integer;
begin
  sent := public.admin_group_message(p_group, p_id, p_body, p_expected);
  if p_id is not null and p_body is not null then
    perform admin_core.write_audit(actor, 'notice.group_message', 'group', p_group, 'group message',
      null, jsonb_build_object('request_id', p_id, 'recipients', sent, 'chars', char_length(p_body)), 'rpc');
  end if;
  return sent;
end $$;

create or replace function public.admin_live_message_checked(p_group text, p_id uuid, p_body text, p_expected integer)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := admin_core.require('notices.manage');
  body text := btrim(p_body);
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
  if body is null or char_length(body) not between 1 and 1000 then
    raise exception 'Invalid message' using errcode = '22023';
  end if;
  if cardinality(recipients) < 1 and not exists (select 1 from support_private.group_messages where id = p_id) then
    raise exception 'No live users' using errcode = 'P0001';
  end if;
  insert into support_private.group_messages(id, actor_id, audience, body_hash)
    values (p_id, actor, aud, md5(body)) on conflict (id) do nothing;
  if not found then
    select * into strict prior from support_private.group_messages where id = p_id;
    if prior.actor_id <> actor or prior.audience <> aud or prior.body_hash <> md5(body) then
      raise exception 'Request ID already used' using errcode = '22023';
    end if;
    return prior.recipient_count;
  end if;
  foreach recipient in array recipients loop
    perform support_private.post(recipient, actor, 'message', body, 'group-message:' || p_id::text || ':' || recipient::text);
  end loop;
  update support_private.group_messages set recipient_count = cardinality(recipients) where id = p_id;
  perform admin_core.write_audit(actor, 'notice.live_message', 'group', aud, 'live message',
    null, jsonb_build_object('request_id', p_id, 'recipients', cardinality(recipients), 'chars', char_length(body)), 'rpc');
  return cardinality(recipients);
end $$;

create or replace function public.admin_send_temporary_payment_message(p_user_id uuid, p_body text, p_minutes integer)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := admin_core.require('payouts.manage');
  message_body text := btrim(p_body);
  sent_at timestamptz;
begin
  if p_minutes is null or p_minutes not in (1,2,5)
     or message_body is null or length(message_body) not between 1 and 1000 then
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
  insert into public.support_messages(user_id,sender_id,kind,body,created_at,expires_at)
    values(p_user_id,actor,'message',message_body,sent_at,sent_at+make_interval(mins=>p_minutes));
  update public.support_threads set last_message_at=greatest(last_message_at,sent_at) where user_id=p_user_id;
end $$;

revoke all on function public.admin_group_message(text, uuid, text, integer), public.admin_group_message_checked(text, uuid, text, integer),
  public.admin_live_message_checked(text, uuid, text, integer), public.admin_send_temporary_payment_message(uuid, text, integer) from public, anon;
grant execute on function public.admin_group_message(text, uuid, text, integer), public.admin_group_message_checked(text, uuid, text, integer),
  public.admin_live_message_checked(text, uuid, text, integer), public.admin_send_temporary_payment_message(uuid, text, integer) to authenticated;

drop function if exists support_private.post_media(uuid, uuid, text, text, text, text, text, text, integer, integer);
drop function if exists support_private.media_text(text, text);
alter table public.support_messages drop column if exists seen_at;
-- media columns: only drop them when no message uses them (otherwise keep, harmless)
do $$ begin
  if not exists (select 1 from public.support_messages where media_kind is not null) then
    alter table public.support_messages drop constraint if exists support_messages_media_check;
    alter table public.support_messages drop column if exists media_kind, drop column if exists media_key, drop column if exists media_thumb, drop column if exists media_w, drop column if exists media_h;
  end if;
end $$;
commit;
