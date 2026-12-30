-- Rollback of 92: admin feed without reactions, no delete function.
begin;
delete from admin_core.menu_map where fn = 'admin_story_delete';
drop function if exists public.admin_story_delete(uuid);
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

revoke all on function public.admin_story_feed(timestamptz, uuid) from public, anon;
grant execute on function public.admin_story_feed(timestamptz, uuid) to authenticated;
commit;
