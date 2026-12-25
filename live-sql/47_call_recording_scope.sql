-- Call recording scope (GK 2026-12-25): all Guests / all Listeners / chosen profiles, profile search with photo, and
-- recording that starts DURING a running call when the admin adds someone. Needs 44, 45, 46. Rollback: 47_call_recording_scope_rollback.sql
begin;
alter table call_rec.settings add column if not exists all_guests boolean not null default false;
alter table call_rec.settings add column if not exists all_listeners boolean not null default false;

-- Would this connected call be recorded now? (switch On, notice set, type matches, a chosen/all-selected person is in it)
create or replace function call_rec.eligible(p_call uuid, p_me uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.cash_dispatches d join public.calls c on c.id = d.call_id
    cross join call_rec.settings s
    where d.call_id = p_call and p_me in (d.caller_id, d.listener_id)
      and d.state = 'connected' and c.ended_at is null
      and s.enabled and btrim(s.notice) <> '' and (s.media_filter = 'both' or s.media_filter = d.media)
      and (s.all_guests or s.all_listeners
           or d.caller_id = any(s.selected_users) or d.listener_id = any(s.selected_users))
  );
$$;
revoke all on function call_rec.eligible(uuid, uuid) from public, anon, authenticated;

create or replace function public.admin_call_recording_settings() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform admin_core.require('settings.manage');
  return (select jsonb_build_object('enabled', s.enabled, 'selectedUsers', s.selected_users, 'mediaFilter', s.media_filter,
    'notice', s.notice, 'allGuests', s.all_guests, 'allListeners', s.all_listeners, 'updatedAt', s.updated_at,
    'selectedProfiles', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'nickname', p.nickname, 'role', p.role, 'avatar', p.avatar_url) order by p.nickname)
      from public.profiles p where p.id = any(s.selected_users)), '[]'::jsonb))
    from call_rec.settings s);
end $$;

-- Profile finder for the admin page (name, role, photo; never needs the ID typed).
create or replace function public.admin_call_recording_profiles(p_search text default '', p_role text default '') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform admin_core.require('settings.manage');
  return coalesce((select jsonb_agg(x) from (
    select jsonb_build_object('id', p.id, 'nickname', p.nickname, 'role', p.role, 'avatar', p.avatar_url) x
    from public.profiles p
    where p.role in ('a', 'b') and (coalesce(p_role, '') = '' or p.role = p_role)
      and (btrim(coalesce(p_search, '')) = '' or p.nickname ilike '%' || btrim(p_search) || '%')
    order by p.nickname limit 40) q), '[]'::jsonb);
end $$;
revoke all on function public.admin_call_recording_profiles(text, text) from public, anon;
grant execute on function public.admin_call_recording_profiles(text, text) to authenticated;

drop function if exists public.admin_set_call_recording_settings(boolean, uuid[], text, text);
create or replace function public.admin_set_call_recording_settings(p_enabled boolean, p_selected_users uuid[], p_media_filter text, p_notice text, p_all_guests boolean, p_all_listeners boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := admin_core.require('settings.manage'); text_ text := btrim(coalesce(p_notice, ''));
begin
  if p_media_filter is null or p_media_filter not in ('both', 'audio', 'video') then
    raise exception 'Invalid call type' using errcode = '22023';
  end if;
  if p_enabled and text_ = '' then raise exception 'Write the notice text first' using errcode = '22023'; end if;
  if p_enabled and not (coalesce(p_all_guests, false) or coalesce(p_all_listeners, false)) and coalesce(cardinality(p_selected_users), 0) = 0 then
    raise exception 'Select at least one user' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_selected_users) as selected(id)
    where not exists (select 1 from public.profiles p where p.id = selected.id and p.role in ('a', 'b'))) then
    raise exception 'Unknown selected user' using errcode = '22023';
  end if;
  update call_rec.settings set enabled = p_enabled, media_filter = p_media_filter, notice = text_,
    all_guests = coalesce(p_all_guests, false), all_listeners = coalesce(p_all_listeners, false),
    selected_users = coalesce(p_selected_users, '{}'::uuid[]), updated_by = actor, updated_at = now() where id;
  perform admin_core.write_audit(actor, 'call_recording.settings', 'call_recording', 'settings', 'Update recording switch', '{}'::jsonb,
    jsonb_build_object('enabled', p_enabled, 'selectedUsers', p_selected_users, 'mediaFilter', p_media_filter, 'notice', text_,
      'allGuests', p_all_guests, 'allListeners', p_all_listeners), 'rpc');
end $$;
revoke all on function public.admin_set_call_recording_settings(boolean, uuid[], text, text, boolean, boolean) from public, anon;
grant execute on function public.admin_set_call_recording_settings(boolean, uuid[], text, text, boolean, boolean) to authenticated;

notify pgrst, 'reload schema';
commit;
