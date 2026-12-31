-- Rollback of 75: feed functions go back to the 74 versions. Photo/video messages already posted stay in the table until they expire.
begin;
delete from admin_core.menu_map where fn in ('admin_story_media_gate', 'admin_story_send_media');
drop function if exists public.admin_story_media_gate(), public.admin_story_send_media(uuid, text, text, text, text, integer, integer);
create or replace function public.story_feed(p_before timestamptz default null, p_id uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles := chat_private.member();
  quota integer := (select daily_limit from chat.story_settings where enabled and (guest_enabled or me.role<>'a'));
  used_count integer := (select used from chat.story_usage where listener=me.id and day=chat_private.today());
begin
  return jsonb_build_object('ready',quota is not null,'enabled',(select enabled from chat.story_settings),
    'balance',chat_private.balance(me.id),
    'price',case when me.role='a' then 100 else (chat_private.settings()).listener_price_paisa end,
    'left',case when me.role='b' then greatest(0,quota-coalesce(used_count,0)) else 0 end,
    'messages',coalesce((select jsonb_agg(row_data order by sent_at desc,id desc) from (
      select m.id,m.body,m.sent_at,m.sender,
        case when p.role='admin' then 'অ্যাডমিন' else p.nickname end as nickname,
        case when p.role='admin' then null else p.avatar_url end as avatar_url,p.role,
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
    'messages', coalesce((select jsonb_agg(row_data order by sent_at desc, id desc) from (
      select m.id, m.body, m.sent_at, m.sender,
        case when p.role = 'admin' then 'অ্যাডমিন' else p.nickname end as nickname, p.role
      from chat.story_messages m join public.profiles p on p.id = m.sender
      where m.sent_at > now() - interval '7 days'
        and (p_before is null or (m.sent_at, m.id) < (p_before, p_id))
      order by m.sent_at desc, m.id desc limit 40
    ) row_data), '[]'::jsonb));
end $$;

revoke all on function public.story_feed(timestamptz, uuid), public.admin_story_feed(timestamptz, uuid) from public, anon;
grant execute on function public.story_feed(timestamptz, uuid), public.admin_story_feed(timestamptz, uuid) to authenticated;
commit;
