-- 90: no message length limit for the admin in the group chat (সবাই মিলে গল্প), text and photo/video caption. Guests/Listeners keep their limits.
-- Same effect as the one-line edit of the two live functions; safe to run after or instead of it. Rollback: 90_group_admin_no_limit_rollback.sql
begin;
create or replace function public.admin_story_send(p_id uuid, p_body text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := admin_core.require('settings.manage');
  msg text := btrim(coalesce(p_body, ''), E' \t\n\r');
  sender uuid;
begin
  if p_id is null then raise exception 'missing_id'; end if;
  if char_length(msg) < 1 then raise exception 'invalid_length'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_id::text, 0));
  if exists (select from chat.story_messages where id = p_id) then return; end if;
  sender := support_private.story_admin_sender(actor);
  if sender is null then raise exception 'no_admin_profile'; end if;
  insert into chat.story_messages(id, sender, body) values (p_id, sender, msg);
  perform admin_core.write_audit(actor, 'story.admin_send', 'story', p_id::text, 'Admin group message',
    '{}'::jsonb, jsonb_build_object('chars', char_length(msg)), 'rpc');
  perform realtime.send('{}'::jsonb, 'refresh', 'everyone_story', false);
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

revoke all on function public.admin_story_send(uuid, text), public.admin_story_send_media(uuid, text, text, text, text, integer, integer) from public, anon;
grant execute on function public.admin_story_send(uuid, text), public.admin_story_send_media(uuid, text, text, text, text, integer, integer) to authenticated;
commit;
