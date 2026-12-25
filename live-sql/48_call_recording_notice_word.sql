-- Call recording notice must itself say it is recording (GK 2026-12-25): the text needs the word "রেকর্ড" or "record".
-- Server refuses to turn On without it, and a call is not recorded if the saved text lacks it. Needs 44-47. Rollback: re-run eligible() and
-- admin_set_call_recording_settings() from 47.
begin;
create or replace function call_rec.eligible(p_call uuid, p_me uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.cash_dispatches d join public.calls c on c.id = d.call_id
    cross join call_rec.settings s
    where d.call_id = p_call and p_me in (d.caller_id, d.listener_id)
      and d.state = 'connected' and c.ended_at is null
      and s.enabled and btrim(s.notice) <> '' and (s.notice ilike '%record%' or s.notice like '%রেকর্ড%') and (s.media_filter = 'both' or s.media_filter = d.media)
      and (s.all_guests or s.all_listeners
           or d.caller_id = any(s.selected_users) or d.listener_id = any(s.selected_users))
  );
$$;
revoke all on function call_rec.eligible(uuid, uuid) from public, anon, authenticated;

create or replace function public.admin_set_call_recording_settings(p_enabled boolean, p_selected_users uuid[], p_media_filter text, p_notice text, p_all_guests boolean, p_all_listeners boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := admin_core.require('settings.manage'); text_ text := btrim(coalesce(p_notice, ''));
begin
  if p_media_filter is null or p_media_filter not in ('both', 'audio', 'video') then
    raise exception 'Invalid call type' using errcode = '22023';
  end if;
  if p_enabled and text_ = '' then raise exception 'Write the notice text first' using errcode = '22023'; end if;
  if p_enabled and not (text_ ilike '%record%' or text_ like '%রেকর্ড%') then raise exception 'Notice must say record' using errcode = '22023'; end if;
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
