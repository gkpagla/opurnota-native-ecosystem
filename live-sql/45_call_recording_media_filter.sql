begin;
alter table call_rec.settings add column if not exists media_filter text not null default 'both'
  check (media_filter in ('both', 'audio', 'video'));

create or replace function public.admin_call_recording_settings() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform admin_core.require('settings.manage');
  return (select jsonb_build_object('enabled', enabled, 'selectedUsers', selected_users, 'mediaFilter', media_filter, 'updatedAt', updated_at) from call_rec.settings);
end $$;

create or replace function public.admin_set_call_recording_settings(p_enabled boolean, p_selected_users uuid[], p_media_filter text) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := admin_core.require('settings.manage');
begin
  if p_media_filter is null or p_media_filter not in ('both', 'audio', 'video') then
    raise exception 'Invalid call type' using errcode = '22023';
  end if;
  if p_enabled and coalesce(cardinality(p_selected_users), 0) = 0 then
    raise exception 'Select at least one user' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_selected_users) as selected(id)
    where not exists (select 1 from public.profiles p where p.id = selected.id and p.role in ('a', 'b'))) then
    raise exception 'Unknown selected user' using errcode = '22023';
  end if;
  update call_rec.settings set enabled = p_enabled, media_filter = p_media_filter, selected_users = coalesce(p_selected_users, '{}'::uuid[]), updated_by = actor, updated_at = now() where id;
  perform admin_core.write_audit(actor, 'call_recording.settings', 'call_recording', 'settings', 'Update recording switch', '{}'::jsonb,
    jsonb_build_object('enabled', p_enabled, 'selectedUsers', p_selected_users, 'mediaFilter', p_media_filter), 'rpc');
end $$;

revoke all on function public.admin_set_call_recording_settings(boolean, uuid[], text) from public, anon;
grant execute on function public.admin_set_call_recording_settings(boolean, uuid[], text) to authenticated;

create or replace function public.call_rec_capture(p_call uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare recording_id uuid;
begin
  insert into call_rec.recordings(call_id, media, guest_id, listener_id)
    select d.call_id, d.media, d.caller_id, d.listener_id
    from public.cash_dispatches d join public.calls c on c.id = d.call_id
    cross join call_rec.settings s
    where d.call_id = p_call and auth.uid() in (d.caller_id, d.listener_id)
      and d.state = 'connected' and c.ended_at is null and s.enabled and (s.media_filter = 'both' or s.media_filter = d.media)
      and (d.caller_id = any(s.selected_users) or d.listener_id = any(s.selected_users))
    on conflict (call_id) do nothing
    returning id into recording_id;
  if recording_id is null then
    select r.id into recording_id from call_rec.recordings r
    join public.cash_dispatches d on d.call_id = r.call_id
    join public.calls c on c.id = d.call_id
    cross join call_rec.settings s
    where r.call_id = p_call and auth.uid() in (r.guest_id, r.listener_id)
      and d.state = 'connected' and c.ended_at is null and r.status = 'starting'
      and s.enabled and (s.media_filter = 'both' or s.media_filter = d.media) and (r.guest_id = any(s.selected_users) or r.listener_id = any(s.selected_users));
  end if;
  return recording_id;
end $$;
notify pgrst, 'reload schema';
commit;
