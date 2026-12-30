-- 92: group chat (সবাই মিলে গল্প), admin side: (1) the admin feed shows who gave which reaction (by name);
--     (2) the admin can delete any message (text, photo or video); it disappears for everyone, reactions go with it.
-- New function admin_story_delete returns the media file names so the admin page can remove the files from R2 too.
-- Safe to run more than once. Rollback: 92_story_admin_moderation_rollback.sql
begin;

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
        m.media_kind, m.media_key, m.media_thumb, m.media_w, m.media_h,
        coalesce((select jsonb_agg(jsonb_build_object('emoji', r.emoji, 'name', rp.nickname, 'role', rp.role) order by r.emoji, rp.nickname)
          from chat.story_reactions r join public.profiles rp on rp.id = r.actor where r.message_id = m.id), '[]'::jsonb) as reactions
      from chat.story_messages m join public.profiles p on p.id = m.sender
      where m.sent_at > now() - interval '7 days'
        and (p_before is null or (m.sent_at, m.id) < (p_before, p_id))
      order by m.sent_at desc, m.id desc limit 40
    ) row_data), '[]'::jsonb));
end $$;

create or replace function public.admin_story_delete(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := admin_core.require('settings.manage');
  m chat.story_messages%rowtype;
begin
  if p_id is null then raise exception 'missing_id'; end if;
  delete from chat.story_messages where id = p_id returning * into m;
  if not found then return '[]'::jsonb; end if;
  perform admin_core.write_audit(actor, 'story.delete', 'story', p_id::text, 'Admin deleted a group message',
    jsonb_build_object('sender', m.sender, 'kind', m.media_kind, 'chars', char_length(m.body)), '{}'::jsonb, 'rpc');
  perform realtime.send('{}'::jsonb, 'refresh', 'everyone_story', false);
  return coalesce((select jsonb_agg(k) from unnest(array[m.media_key, m.media_thumb]) k where k is not null), '[]'::jsonb);
end $$;

insert into admin_core.menu_map (fn, menu, is_write, need_perm) values
  ('admin_story_delete', 'groupchat', true, false)
on conflict do nothing;

revoke all on function public.admin_story_feed(timestamptz, uuid), public.admin_story_delete(uuid) from public, anon;
grant execute on function public.admin_story_feed(timestamptz, uuid), public.admin_story_delete(uuid) to authenticated;
commit;
