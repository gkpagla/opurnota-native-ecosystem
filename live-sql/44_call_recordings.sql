-- Call recordings (GK 2026-12-25), TEST ONLY. Off by default. Additive: no money/call billing touched.
-- Test scaffolding for private R2 downloads and expiry. Capture is pending.
-- Rollback: 44_call_recordings_rollback.sql
create schema if not exists call_rec;
revoke all on schema call_rec from public, anon, authenticated;

create table if not exists call_rec.settings (
  id boolean primary key default true check (id),
  enabled boolean not null default false,
  selected_users uuid[] not null default '{}',
  updated_by uuid, updated_at timestamptz not null default now()
);
insert into call_rec.settings (id) values (true) on conflict do nothing;

create table if not exists call_rec.recordings (
  id uuid primary key default gen_random_uuid(),
  call_id uuid not null unique,
  media text not null check (media in ('audio','video')),
  guest_id uuid not null, listener_id uuid not null,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  status text not null default 'starting' check (status in ('starting','recording','uploaded','failed','deleted')),
  files jsonb not null default '[]'::jsonb,
  uploaded_at timestamptz, delete_after timestamptz, error text
);
create index if not exists call_rec_recordings_started on call_rec.recordings(started_at desc);
alter table call_rec.settings enable row level security;
alter table call_rec.recordings enable row level security;
revoke all on all tables in schema call_rec from public, anon, authenticated;

-- Worker only (service role): bookkeeping.
create or replace function public.call_rec_mark(p_id uuid, p_status text, p_files jsonb, p_error text) returns void
language sql security definer set search_path = '' as $$
  update call_rec.recordings set
    status = p_status,
    files = coalesce(p_files, files), error = p_error,
    ended_at = case when p_status in ('uploaded','failed') then coalesce(ended_at, now()) else ended_at end,
    uploaded_at = case when p_status = 'uploaded' then coalesce(uploaded_at, now()) else uploaded_at end,
    delete_after = case when p_status = 'uploaded' then coalesce(uploaded_at, now()) + interval '1 hour' else delete_after end
  where id = p_id and (status = 'starting' or p_status = 'deleted');
$$;
create or replace function public.call_rec_pending() returns setof call_rec.recordings
language sql stable security definer set search_path = '' as $$
  select * from call_rec.recordings
  where (status = 'uploaded' and delete_after <= now())
    or (status = 'starting' and started_at <= now() - interval '5 hours');
$$;
revoke all on function public.call_rec_mark(uuid, text, jsonb, text) from public, anon, authenticated;
revoke all on function public.call_rec_pending() from public, anon, authenticated;
grant execute on function public.call_rec_mark(uuid, text, jsonb, text) to service_role;
grant execute on function public.call_rec_pending() to service_role;
grant usage on schema call_rec to service_role;


-- Admin (settings.manage). Switch changes are audited.
create or replace function public.admin_call_recording_settings() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform admin_core.require('settings.manage');
  return (select jsonb_build_object('enabled', enabled, 'selectedUsers', selected_users, 'updatedAt', updated_at) from call_rec.settings);
end $$;

create or replace function public.admin_set_call_recording_settings(p_enabled boolean, p_selected_users uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := admin_core.require('settings.manage');
begin
  if p_enabled and coalesce(cardinality(p_selected_users), 0) = 0 then
    raise exception 'Select at least one user' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_selected_users) as selected(id)
    where not exists (select 1 from public.profiles p where p.id = selected.id and p.role in ('a', 'b'))) then
    raise exception 'Unknown selected user' using errcode = '22023';
  end if;
  update call_rec.settings set enabled = p_enabled, selected_users = coalesce(p_selected_users, '{}'::uuid[]), updated_by = actor, updated_at = now() where id;
  perform admin_core.write_audit(actor, 'call_recording.settings', 'call_recording', 'settings', 'Update recording switch', '{}'::jsonb,
    jsonb_build_object('enabled', p_enabled, 'selectedUsers', p_selected_users), 'rpc');
end $$;

create or replace function public.admin_call_recordings_checked(p_limit integer default 100) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform admin_core.require('settings.manage');
  return coalesce((select jsonb_agg(x order by x->>'startedAt' desc) from (
    select jsonb_build_object('id', r.id, 'media', r.media, 'status', r.status, 'startedAt', r.started_at, 'endedAt', r.ended_at,
      'deleteAfter', r.delete_after, 'error', r.error, 'files', r.files,
      'guest', coalesce(g.nickname, g.id::text), 'listener', coalesce(l.nickname, l.id::text)) x
    from call_rec.recordings r
    left join public.profiles g on g.id = r.guest_id left join public.profiles l on l.id = r.listener_id
    order by r.started_at desc limit least(greatest(coalesce(p_limit, 100), 1), 200)) q), '[]'::jsonb);
end $$;

-- Download gate: permission check + audit row, returns the file list. Worker streams the file only after this passes.
create or replace function public.admin_call_recording_download(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare actor uuid := admin_core.require('settings.manage'); r call_rec.recordings%rowtype;
begin
  select * into r from call_rec.recordings where id = p_id;
  if not found or r.status <> 'uploaded' or r.delete_after <= now() then raise exception 'not_available' using errcode = '22023'; end if;
  perform admin_core.write_audit(actor, 'call_recording.download', 'call_recording', p_id::text, 'download', '{}'::jsonb, '{}'::jsonb, 'rpc');
  return r.files;
end $$;

revoke all on function public.admin_call_recording_settings() from public, anon;
revoke all on function public.admin_set_call_recording_settings(boolean, uuid[]) from public, anon;
revoke all on function public.admin_call_recordings_checked(integer) from public, anon;
revoke all on function public.admin_call_recording_download(uuid) from public, anon;
grant execute on function public.admin_call_recording_settings() to authenticated;
grant execute on function public.admin_set_call_recording_settings(boolean, uuid[]) to authenticated;
grant execute on function public.admin_call_recordings_checked(integer) to authenticated;
grant execute on function public.admin_call_recording_download(uuid) to authenticated;

-- Both parties in a selected, connected instant call share one recording row.
create or replace function public.call_rec_capture(p_call uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare recording_id uuid;
begin
  insert into call_rec.recordings(call_id, media, guest_id, listener_id)
    select d.call_id, d.media, d.caller_id, d.listener_id
    from public.cash_dispatches d join public.calls c on c.id = d.call_id
    cross join call_rec.settings s
    where d.call_id = p_call and auth.uid() in (d.caller_id, d.listener_id)
      and d.state = 'connected' and c.ended_at is null and s.enabled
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
      and s.enabled and (r.guest_id = any(s.selected_users) or r.listener_id = any(s.selected_users));
  end if;
  return recording_id;
end $$;

create or replace function public.call_rec_can_upload(p_id uuid, p_slot int) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from call_rec.recordings
    where id = p_id and status = 'starting'
      and ((p_slot = 0 and listener_id = auth.uid()) or (p_slot = 1 and guest_id = auth.uid()))
      and started_at > now() - interval '5 hours'
  );
$$;
revoke all on function public.call_rec_capture(uuid), public.call_rec_can_upload(uuid, int) from public, anon;
grant execute on function public.call_rec_capture(uuid), public.call_rec_can_upload(uuid, int) to authenticated;
