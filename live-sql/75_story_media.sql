-- 75: admin can post a photo or video in the group chat (সবাই মিলে গল্প). Run after 74. Safe to run more than once.
-- Files live in Cloudflare R2 (Worker opurnota-chat-media); only the link is stored here. They delete themselves after 7 days.
-- Rollback: 75_story_media_rollback.sql
begin;

alter table chat.story_messages
  add column if not exists media_kind text check (media_kind in ('image', 'video')),
  add column if not exists media_key text,
  add column if not exists media_thumb text,
  add column if not exists media_w integer,
  add column if not exists media_h integer;
alter table chat.story_settings add column if not exists media_base text;
update chat.story_settings set media_base = 'https://opurnota-chat-media.opurnota-bd.workers.dev/m/' where media_base is null;

-- The app feed: same as 74, plus the media fields and the link base.
create or replace function public.story_feed(p_before timestamptz default null, p_id uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles := chat_private.member();
  quota integer := (select daily_limit from chat.story_settings where enabled and (guest_enabled or me.role<>'a'));
  used_count integer := (select used from chat.story_usage where listener=me.id and day=chat_private.today());
begin
  return jsonb_build_object('ready',quota is not null,'enabled',(select enabled from chat.story_settings),
    'media_base',(select media_base from chat.story_settings),
    'balance',chat_private.balance(me.id),
    'price',case when me.role='a' then 100 else (chat_private.settings()).listener_price_paisa end,
    'left',case when me.role='b' then greatest(0,quota-coalesce(used_count,0)) else 0 end,
    'messages',coalesce((select jsonb_agg(row_data order by sent_at desc,id desc) from (
      select m.id,m.body,m.sent_at,m.sender,
        case when p.role='admin' then 'অ্যাডমিন' else p.nickname end as nickname,
        case when p.role='admin' then null else p.avatar_url end as avatar_url,p.role,
        m.media_kind,m.media_key,m.media_thumb,m.media_w,m.media_h,
        chat_private.story_counts(m.id,me.id) reactions
      from chat.story_messages m join public.profiles p on p.id=m.sender
      where m.sent_at > now()-interval '7 days'
        and (p_before is null or (m.sent_at,m.id)<(p_before,p_id))
      order by m.sent_at desc,m.id desc limit 40
    ) row_data),'[]'::jsonb));
end;
$$;

create or replace function public.admin_story_feed(p_before timestamptz default null, p_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform admin_core.require('settings.manage');
  return jsonb_build_object(
    'enabled', (select enabled from chat.story_settings),
    'guest_enabled', (select guest_enabled from chat.story_settings),
    'media_base', (select media_base from chat.story_settings),
    'messages', coalesce((select jsonb_agg(row_data order by sent_at desc, id desc) from (
      select m.id, m.body, m.sent_at, m.sender,
        case when p.role = 'admin' then 'অ্যাডমিন' else p.nickname end as nickname, p.role,
        m.media_kind, m.media_key, m.media_thumb, m.media_w, m.media_h
      from chat.story_messages m join public.profiles p on p.id = m.sender
      where m.sent_at > now() - interval '7 days'
        and (p_before is null or (m.sent_at, m.id) < (p_before, p_id))
      order by m.sent_at desc, m.id desc limit 40
    ) row_data), '[]'::jsonb));
end $$;

-- Called by the media Worker as the logged-in admin: true only for an admin who may manage settings.
create or replace function public.admin_story_media_gate()
returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  perform admin_core.require('settings.manage');
  return true;
end $$;

create or replace function public.admin_story_send_media(p_id uuid, p_body text, p_kind text, p_key text, p_thumb text, p_w integer, p_h integer)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := admin_core.require('settings.manage');
  caption text := btrim(coalesce(p_body, ''), E' \t\n\r');
  sender uuid;
begin
  if p_id is null then raise exception 'missing_id'; end if;
  if p_kind not in ('image', 'video') then raise exception 'bad_kind'; end if;
  if p_key is null or p_key !~ ('^[a-f0-9]{8}-([a-f0-9]{4}-){3}[a-f0-9]{12}\.' || case p_kind when 'image' then 'jpg' else 'mp4' end || '$') then
    raise exception 'bad_key';
  end if;
  if p_thumb is not null and p_thumb !~ '^[a-f0-9]{8}-([a-f0-9]{4}-){3}[a-f0-9]{12}-t\.jpg$' then raise exception 'bad_key'; end if;
  if char_length(caption) > 1000 then raise exception 'invalid_length'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_id::text, 0));
  if exists (select from chat.story_messages where id = p_id) then return; end if;
  sender := support_private.story_admin_sender(actor);
  if sender is null then raise exception 'no_admin_profile'; end if;
  insert into chat.story_messages(id, sender, body, media_kind, media_key, media_thumb, media_w, media_h)
    values (p_id, sender, case when caption <> '' then caption when p_kind = 'image' then '📷 ছবি' else '🎬 ভিডিও' end,
            p_kind, p_key, p_thumb, nullif(least(greatest(coalesce(p_w, 0), 0), 20000), 0), nullif(least(greatest(coalesce(p_h, 0), 0), 20000), 0));
  perform admin_core.write_audit(actor, 'story.admin_send_media', 'story', p_id::text, 'Admin group ' || p_kind,
    '{}'::jsonb, jsonb_build_object('kind', p_kind), 'rpc');
  perform realtime.send('{}'::jsonb, 'refresh', 'everyone_story', false);
end $$;

insert into admin_core.menu_map (fn, menu, is_write, need_perm) values
  ('admin_story_media_gate', 'groupchat', true, false),
  ('admin_story_send_media', 'groupchat', true, false)
on conflict do nothing;

revoke all on function public.story_feed(timestamptz, uuid), public.admin_story_feed(timestamptz, uuid),
  public.admin_story_media_gate(), public.admin_story_send_media(uuid, text, text, text, text, integer, integer) from public, anon;
grant execute on function public.story_feed(timestamptz, uuid), public.admin_story_feed(timestamptz, uuid),
  public.admin_story_media_gate(), public.admin_story_send_media(uuid, text, text, text, text, integer, integer) to authenticated;
commit;
