-- Call recordings (GK 2026-12-25), TEST ONLY. Off by default. Additive: no money/call billing touched.
-- Recording starts only when admin switch is ON, the admin notice text is not empty, and BOTH people confirmed they saw it.
-- Files live in private R2 (written by Agora Cloud Recording); services/call-recorder deletes them 1 hour after upload.
-- Rollback: 44_call_recordings_rollback.sql
create schema if not exists call_rec;
revoke all on schema call_rec from public, anon, authenticated;

create table if not exists call_rec.settings (
  id boolean primary key default true check (id),
  enabled boolean not null default false,
  notice text not null default '',
  updated_by uuid, updated_at timestamptz not null default now()
);
insert into call_rec.settings (id) values (true) on conflict do nothing;

create table if not exists call_rec.acks (
  call_id uuid not null, user_id uuid not null, created_at timestamptz not null default now(),
  primary key (call_id, user_id)
);
create table if not exists call_rec.recordings (
  id uuid primary key default gen_random_uuid(),
  call_id uuid not null unique,
  media text not null check (media in ('audio','video')),
  guest_id uuid not null, listener_id uuid not null,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  status text not null default 'starting' check (status in ('starting','recording','uploaded','failed','deleted')),
  resource_id text, sid text,
  files jsonb not null default '[]'::jsonb,
  uploaded_at timestamptz, delete_after timestamptz, error text
);
create index if not exists call_rec_recordings_started on call_rec.recordings(started_at desc);
alter table call_rec.settings enable row level security;
alter table call_rec.acks enable row level security;
alter table call_rec.recordings enable row level security;
revoke all on all tables in schema call_rec from public, anon, authenticated;

-- Notice both apps show before recording. enabled is true only when the switch is on AND the notice is not empty.
create or replace function public.call_recording_notice() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('enabled', s.enabled and btrim(s.notice) <> '', 'notice', s.notice) from call_rec.settings s;
$$;

-- Other person if me is a party of a LIVE instant call, else null (same rule as call_chat.peer).
create or replace function call_rec.party(p_call uuid, p_me uuid) returns table (media text, guest uuid, listener uuid)
language sql stable security definer set search_path = '' as $$
  select d.media, d.caller_id, d.listener_id from public.cash_dispatches d join public.calls c on c.id = d.call_id
  where d.call_id = p_call and d.state = 'connected' and c.ended_at is null and (d.caller_id = p_me or d.listener_id = p_me) limit 1;
$$;
revoke all on function call_rec.party(uuid, uuid) from public, anon, authenticated;

-- Each person's app calls this AFTER showing the notice text on screen.
create or replace function public.call_recording_ack(p_call uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); s call_rec.settings%rowtype;
begin
  if me is null or not exists (select 1 from call_rec.party(p_call, me)) then raise exception 'call_not_active' using errcode = '22023'; end if;
  select * into s from call_rec.settings;
  if not s.enabled or btrim(s.notice) = '' then return jsonb_build_object('ok', false, 'reason', 'off'); end if;
  insert into call_rec.acks(call_id, user_id) values (p_call, me) on conflict do nothing;
  return jsonb_build_object('ok', true);
end $$;

-- Worker calls this with the caller's own JWT. Creates the row only when switch ON + notice set + both people acked.
create or replace function public.call_recording_begin(p_call uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); s call_rec.settings%rowtype; p record; r call_rec.recordings%rowtype;
begin
  if me is null then raise exception 'not_allowed' using errcode = '42501'; end if;
  select * into p from call_rec.party(p_call, me);
  if p.guest is null then raise exception 'call_not_active' using errcode = '22023'; end if;
  select * into s from call_rec.settings;
  if not s.enabled or btrim(s.notice) = '' then return jsonb_build_object('ok', false, 'reason', 'off'); end if;
  if (select count(*) from call_rec.acks where call_id = p_call and user_id in (p.guest, p.listener)) < 2 then
    return jsonb_build_object('ok', false, 'reason', 'waiting_ack');
  end if;
  insert into call_rec.recordings(call_id, media, guest_id, listener_id) values (p_call, p.media, p.guest, p.listener)
    on conflict (call_id) do nothing;
  select * into r from call_rec.recordings where call_id = p_call;
  return jsonb_build_object('ok', true, 'id', r.id, 'media', r.media, 'status', r.status, 'new', r.resource_id is null);
end $$;

-- Worker only (service role): bookkeeping.
create or replace function public.call_rec_mark(p_id uuid, p_status text, p_resource text, p_sid text, p_files jsonb, p_error text) returns void
language sql security definer set search_path = '' as $$
  update call_rec.recordings set
    status = p_status,
    resource_id = coalesce(p_resource, resource_id), sid = coalesce(p_sid, sid),
    files = coalesce(p_files, files), error = p_error,
    ended_at = case when p_status in ('uploaded','failed') then coalesce(ended_at, now()) else ended_at end,
    uploaded_at = case when p_status = 'uploaded' then coalesce(uploaded_at, now()) else uploaded_at end,
    delete_after = case when p_status = 'uploaded' then coalesce(uploaded_at, now()) + interval '1 hour' else delete_after end
  where id = p_id;
$$;
create or replace function public.call_rec_pending() returns setof call_rec.recordings
language sql stable security definer set search_path = '' as $$
  select * from call_rec.recordings
  where (status in ('starting','recording') and started_at < now() - interval '2 minutes')
     or (status = 'uploaded' and delete_after <= now());
$$;
revoke all on function public.call_rec_mark(uuid, text, text, text, jsonb, text) from public, anon, authenticated;
revoke all on function public.call_rec_pending() from public, anon, authenticated;
grant execute on function public.call_rec_mark(uuid, text, text, text, jsonb, text) to service_role;
grant execute on function public.call_rec_pending() to service_role;
grant usage on schema call_rec to service_role;

grant execute on function public.call_recording_notice() to authenticated;
grant execute on function public.call_recording_ack(uuid) to authenticated;
grant execute on function public.call_recording_begin(uuid) to authenticated;

-- Admin (settings.manage). Switch/notice changes need a reason and are audited.
create or replace function public.admin_call_recording_settings() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform admin_core.require('settings.manage');
  return (select jsonb_build_object('enabled', enabled, 'notice', notice, 'updatedAt', updated_at) from call_rec.settings);
end $$;

create or replace function public.admin_set_call_recording_settings(p_enabled boolean, p_notice text, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := admin_core.require('settings.manage'); why text := nullif(btrim(p_reason), '');
begin
  if why is null then raise exception 'reason_required' using errcode = '22023'; end if;
  if p_enabled and btrim(coalesce(p_notice, '')) = '' then raise exception 'notice_required' using errcode = '22023'; end if;
  update call_rec.settings set enabled = p_enabled, notice = btrim(coalesce(p_notice, '')), updated_by = actor, updated_at = now();
  perform admin_core.write_audit(actor, 'call_recording.settings', 'call_recording', 'settings', why, '{}'::jsonb,
    jsonb_build_object('enabled', p_enabled), 'rpc');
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
  if not found or r.status <> 'uploaded' then raise exception 'not_available' using errcode = '22023'; end if;
  perform admin_core.write_audit(actor, 'call_recording.download', 'call_recording', p_id::text, 'download', '{}'::jsonb, '{}'::jsonb, 'rpc');
  return r.files;
end $$;

revoke all on function public.admin_call_recording_settings() from public, anon;
revoke all on function public.admin_set_call_recording_settings(boolean, text, text) from public, anon;
revoke all on function public.admin_call_recordings_checked(integer) from public, anon;
revoke all on function public.admin_call_recording_download(uuid) from public, anon;
grant execute on function public.admin_call_recording_settings() to authenticated;
grant execute on function public.admin_set_call_recording_settings(boolean, text, text) to authenticated;
grant execute on function public.admin_call_recordings_checked(integer) to authenticated;
grant execute on function public.admin_call_recording_download(uuid) to authenticated;
