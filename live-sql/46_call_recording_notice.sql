-- Call recording notice (GK 2026-12-25 "Yes"). Admin writes the notice text (nothing hardcoded). Recording is refused by the
-- server unless the switch is On, the notice is not empty, and BOTH people confirmed they saw it. Also: failure reason is kept on the row.
-- Needs 44 + 45. Rollback: 46_call_recording_notice_rollback.sql
begin;
alter table call_rec.settings add column if not exists notice text not null default '';

create table if not exists call_rec.acks (
  call_id uuid not null, user_id uuid not null, created_at timestamptz not null default now(),
  primary key (call_id, user_id)
);
alter table call_rec.acks enable row level security;
revoke all on call_rec.acks from public, anon, authenticated;

-- The connected instant call of me that WOULD be recorded (switch On, notice set, selected user in it, type matches).
create or replace function call_rec.eligible(p_call uuid, p_me uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.cash_dispatches d join public.calls c on c.id = d.call_id
    cross join call_rec.settings s
    where d.call_id = p_call and p_me in (d.caller_id, d.listener_id)
      and d.state = 'connected' and c.ended_at is null
      and s.enabled and btrim(s.notice) <> '' and (s.media_filter = 'both' or s.media_filter = d.media)
      and (d.caller_id = any(s.selected_users) or d.listener_id = any(s.selected_users))
  );
$$;
revoke all on function call_rec.eligible(uuid, uuid) from public, anon, authenticated;

-- Apps call this first: shows the admin text only for a call that will be recorded.
create or replace function public.call_rec_notice(p_call uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when call_rec.eligible(p_call, auth.uid())
    then jsonb_build_object('enabled', true, 'notice', (select notice from call_rec.settings))
    else jsonb_build_object('enabled', false, 'notice', '') end;
$$;

-- Each app calls this AFTER the notice is on screen.
create or replace function public.call_rec_ack(p_call uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not call_rec.eligible(p_call, auth.uid()) then return false; end if;
  insert into call_rec.acks(call_id, user_id) values (p_call, auth.uid()) on conflict do nothing;
  return true;
end $$;

create or replace function public.call_rec_capture(p_call uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare recording_id uuid;
begin
  if auth.uid() is null or not call_rec.eligible(p_call, auth.uid()) then return null; end if;
  if (select count(distinct a.user_id) from call_rec.acks a
      join public.cash_dispatches d on d.call_id = a.call_id and a.user_id in (d.caller_id, d.listener_id)
      where a.call_id = p_call) < 2 then return null; end if;
  insert into call_rec.recordings(call_id, media, guest_id, listener_id)
    select d.call_id, d.media, d.caller_id, d.listener_id from public.cash_dispatches d where d.call_id = p_call
    on conflict (call_id) do nothing
    returning id into recording_id;
  if recording_id is null then
    select r.id into recording_id from call_rec.recordings r
    where r.call_id = p_call and r.status = 'starting' and auth.uid() in (r.guest_id, r.listener_id);
  end if;
  return recording_id;
end $$;

-- A phone reports why its file did not arrive (only for its own recording, only while waiting).
create or replace function public.call_rec_fail(p_id uuid, p_error text) returns void
language sql security definer set search_path = '' as $$
  update call_rec.recordings set error = left(concat_ws(' | ', error, left(coalesce(p_error, 'unknown'), 120)), 300)
  where id = p_id and status = 'starting' and auth.uid() in (guest_id, listener_id);
$$;
revoke all on function public.call_rec_notice(uuid), public.call_rec_ack(uuid), public.call_rec_capture(uuid), public.call_rec_fail(uuid, text) from public, anon;
grant execute on function public.call_rec_notice(uuid), public.call_rec_ack(uuid), public.call_rec_capture(uuid), public.call_rec_fail(uuid, text) to authenticated;

create or replace function public.admin_call_recording_settings() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform admin_core.require('settings.manage');
  return (select jsonb_build_object('enabled', enabled, 'selectedUsers', selected_users, 'mediaFilter', media_filter, 'notice', notice, 'updatedAt', updated_at) from call_rec.settings);
end $$;

drop function if exists public.admin_set_call_recording_settings(boolean, uuid[], text);
drop function if exists public.admin_set_call_recording_settings(boolean, uuid[]);
create or replace function public.admin_set_call_recording_settings(p_enabled boolean, p_selected_users uuid[], p_media_filter text, p_notice text) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := admin_core.require('settings.manage'); text_ text := btrim(coalesce(p_notice, ''));
begin
  if p_media_filter is null or p_media_filter not in ('both', 'audio', 'video') then
    raise exception 'Invalid call type' using errcode = '22023';
  end if;
  if p_enabled and text_ = '' then raise exception 'Write the notice text first' using errcode = '22023'; end if;
  if p_enabled and coalesce(cardinality(p_selected_users), 0) = 0 then
    raise exception 'Select at least one user' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_selected_users) as selected(id)
    where not exists (select 1 from public.profiles p where p.id = selected.id and p.role in ('a', 'b'))) then
    raise exception 'Unknown selected user' using errcode = '22023';
  end if;
  update call_rec.settings set enabled = p_enabled, media_filter = p_media_filter, notice = text_,
    selected_users = coalesce(p_selected_users, '{}'::uuid[]), updated_by = actor, updated_at = now() where id;
  perform admin_core.write_audit(actor, 'call_recording.settings', 'call_recording', 'settings', 'Update recording switch', '{}'::jsonb,
    jsonb_build_object('enabled', p_enabled, 'selectedUsers', p_selected_users, 'mediaFilter', p_media_filter, 'notice', text_), 'rpc');
end $$;
revoke all on function public.admin_set_call_recording_settings(boolean, uuid[], text, text) from public, anon;
grant execute on function public.admin_set_call_recording_settings(boolean, uuid[], text, text) to authenticated;

notify pgrst, 'reload schema';
commit;
