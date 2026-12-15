-- Admin "Broadcast" push (FCM) to ALL installed Guest or Listener apps, logged in or not. SANDBOX / STAGING ONLY.
-- Additive: new schema native_push (created here if missing), new tables and RPCs. No money, billing or live rule is touched.
-- Switch is OFF by default (broadcast_settings.enabled). Permission: notices.manage. Every action needs a reason and is audited.

create schema if not exists native_push;
revoke all on schema native_push from public, anon, authenticated;

-- Device tokens of installed apps (no user id: works for logged-out phones). Token is the only data kept.
create table native_push.broadcast_devices (
  token text primary key check (length(token) between 20 and 4096),
  app text not null check (app in ('guest', 'listener')),
  refreshed_at timestamptz not null default now()
);
create index broadcast_devices_app_idx on native_push.broadcast_devices (app, token);
alter table native_push.broadcast_devices enable row level security;
revoke all on native_push.broadcast_devices from public, anon, authenticated;

create table native_push.broadcast_settings (
  id boolean primary key default true check (id),
  enabled boolean not null default false,
  min_gap_minutes integer not null default 60 check (min_gap_minutes between 0 and 10080),
  updated_at timestamptz not null default now()
);
insert into native_push.broadcast_settings default values;
alter table native_push.broadcast_settings enable row level security;
revoke all on native_push.broadcast_settings from public, anon, authenticated;

create table native_push.broadcasts (
  id uuid primary key,
  audience text not null check (audience in ('guest', 'listener')),
  title text not null check (char_length(title) between 1 and 60),
  body text not null check (char_length(body) between 1 and 300),
  image_url text check (image_url is null or (image_url ~ '^https://' and char_length(image_url) <= 500)),
  scheduled_at timestamptz not null default now(),
  status text not null default 'scheduled' check (status in ('scheduled', 'sending', 'sent', 'cancelled', 'failed')),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  sent_count integer not null default 0,
  failed_count integer not null default 0
);
create index broadcasts_status_idx on native_push.broadcasts (status, scheduled_at);
alter table native_push.broadcasts enable row level security;
revoke all on native_push.broadcasts from public, anon, authenticated;

-- Phone registers its FCM token (no sign-in needed). Token validity is only proved when FCM accepts it.
create function public.native_broadcast_register(p_token text, p_app text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_app not in ('guest', 'listener') or p_token is null or length(p_token) not between 20 and 4096 then
    raise exception 'Invalid device' using errcode = '22023';
  end if;
  insert into native_push.broadcast_devices(token, app) values (p_token, p_app)
  on conflict (token) do update set app = excluded.app, refreshed_at = now();
end $$;
revoke all on function public.native_broadcast_register(text, text) from public;
grant execute on function public.native_broadcast_register(text, text) to anon, authenticated;

-- Admin: settings -------------------------------------------------------------------------------
create function public.admin_broadcast_settings() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s native_push.broadcast_settings;
begin
  perform admin_core.require('notices.manage');
  select * into s from native_push.broadcast_settings;
  return jsonb_build_object('enabled', s.enabled, 'minGapMinutes', s.min_gap_minutes,
    'guestDevices', (select count(*) from native_push.broadcast_devices where app = 'guest'),
    'listenerDevices', (select count(*) from native_push.broadcast_devices where app = 'listener'));
end $$;

create function public.admin_broadcast_set_settings(p_enabled boolean, p_min_gap_minutes integer, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := admin_core.require('settings.manage'); old native_push.broadcast_settings;
begin
  if nullif(btrim(p_reason), '') is null or char_length(p_reason) > 500 then raise exception 'Reason required' using errcode = '22023'; end if;
  if p_min_gap_minutes not between 0 and 10080 then raise exception 'Gap must be 0..10080 minutes' using errcode = '22023'; end if;
  select * into old from native_push.broadcast_settings for update;
  update native_push.broadcast_settings set enabled = p_enabled, min_gap_minutes = p_min_gap_minutes, updated_at = now();
  perform admin_core.write_audit(actor, 'broadcast.settings', 'broadcast_settings', 'broadcast', p_reason,
    jsonb_build_object('enabled', old.enabled, 'minGapMinutes', old.min_gap_minutes),
    jsonb_build_object('enabled', p_enabled, 'minGapMinutes', p_min_gap_minutes), 'rpc');
end $$;

-- Admin: create / cancel / list -------------------------------------------------------------------
-- p_id makes a retry idempotent. p_scheduled_at null = send now (the admin screen then calls the sender).
create function public.admin_broadcast_create(
  p_id uuid, p_audience text, p_title text, p_body text, p_image_url text, p_scheduled_at timestamptz, p_reason text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := admin_core.require('notices.manage'); s native_push.broadcast_settings;
  at_ timestamptz := coalesce(p_scheduled_at, now()); gap interval; row_ native_push.broadcasts;
begin
  if nullif(btrim(p_reason), '') is null or char_length(p_reason) > 500 then raise exception 'Reason required' using errcode = '22023'; end if;
  select * into s from native_push.broadcast_settings;
  if not s.enabled then raise exception 'Broadcast is switched off' using errcode = '55000'; end if;
  select * into row_ from native_push.broadcasts where id = p_id;
  if found then return to_jsonb(row_); end if;
  if p_scheduled_at is not null and p_scheduled_at < now() - interval '1 minute' then
    raise exception 'Schedule time is in the past' using errcode = '22023';
  end if;
  gap := make_interval(mins => s.min_gap_minutes);
  if exists (select 1 from native_push.broadcasts b where b.audience = p_audience and b.status in ('scheduled', 'sending', 'sent')
             and abs(extract(epoch from (b.scheduled_at - at_))) < extract(epoch from gap)) then
    raise exception 'Too soon after another % broadcast (min gap % minutes)', p_audience, s.min_gap_minutes using errcode = '55000';
  end if;
  insert into native_push.broadcasts(id, audience, title, body, image_url, scheduled_at, created_by)
  values (p_id, p_audience, btrim(p_title), btrim(p_body), nullif(btrim(p_image_url), ''), at_, actor) returning * into row_;
  perform admin_core.write_audit(actor, 'broadcast.create', 'broadcast', p_id::text, p_reason, null,
    jsonb_build_object('audience', p_audience, 'title', row_.title, 'body', row_.body, 'image', row_.image_url, 'scheduledAt', at_), 'rpc');
  return to_jsonb(row_);
end $$;

create function public.admin_broadcast_cancel(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := admin_core.require('notices.manage');
begin
  if nullif(btrim(p_reason), '') is null or char_length(p_reason) > 500 then raise exception 'Reason required' using errcode = '22023'; end if;
  update native_push.broadcasts set status = 'cancelled' where id = p_id and status = 'scheduled';
  if not found then raise exception 'Only a scheduled broadcast can be cancelled' using errcode = '55000'; end if;
  perform admin_core.write_audit(actor, 'broadcast.cancel', 'broadcast', p_id::text, p_reason, null, null, 'rpc');
end $$;

create function public.admin_broadcast_list(p_limit integer default 50) returns setof native_push.broadcasts
language plpgsql stable security definer set search_path = '' as $$
begin
  perform admin_core.require('notices.manage');
  return query select * from native_push.broadcasts order by created_at desc limit least(greatest(p_limit, 1), 100);
end $$;

-- Sender (Edge Function native-broadcast) -----------------------------------------------------------
-- Admin "send now": claims one due broadcast for the calling admin (checks permission + switch).
create function public.admin_broadcast_claim(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r native_push.broadcasts;
begin
  perform admin_core.require('notices.manage');
  if not (select enabled from native_push.broadcast_settings) then raise exception 'Broadcast is switched off' using errcode = '55000'; end if;
  update native_push.broadcasts set status = 'sending' where id = p_id and status = 'scheduled' and scheduled_at <= now() + interval '1 minute'
  returning * into r;
  return case when r.id is null then null else to_jsonb(r) end;
end $$;

-- Timer (service role only): claims the next due broadcast.
create function public.native_broadcast_claim_due() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r native_push.broadcasts;
begin
  if not (select enabled from native_push.broadcast_settings) then return null; end if;
  update native_push.broadcasts set status = 'sending' where id = (
    select id from native_push.broadcasts where status = 'scheduled' and scheduled_at <= now()
    order by scheduled_at for update skip locked limit 1) returning * into r;
  return case when r.id is null then null else to_jsonb(r) end;
end $$;

create function public.native_broadcast_tokens(p_app text, p_after text, p_limit integer) returns setof text
language sql stable security definer set search_path = '' as $$
  select token from native_push.broadcast_devices
  where app = p_app and refreshed_at > now() - interval '60 days' and token > coalesce(p_after, '')
  order by token limit least(p_limit, 500);
$$;

create function public.native_broadcast_finish(p_id uuid, p_sent integer, p_failed integer, p_gone text[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update native_push.broadcasts set status = case when p_sent > 0 or p_failed = 0 then 'sent' else 'failed' end,
    sent_at = now(), sent_count = p_sent, failed_count = p_failed where id = p_id and status = 'sending';
  delete from native_push.broadcast_devices where token = any(coalesce(p_gone, '{}'));
end $$;

revoke all on function
  public.admin_broadcast_settings(), public.admin_broadcast_set_settings(boolean, integer, text),
  public.admin_broadcast_create(uuid, text, text, text, text, timestamptz, text), public.admin_broadcast_cancel(uuid, text),
  public.admin_broadcast_list(integer), public.admin_broadcast_claim(uuid), public.native_broadcast_claim_due(),
  public.native_broadcast_tokens(text, text, integer), public.native_broadcast_finish(uuid, integer, integer, text[])
from public, anon;
grant execute on function
  public.admin_broadcast_settings(), public.admin_broadcast_set_settings(boolean, integer, text),
  public.admin_broadcast_create(uuid, text, text, text, text, timestamptz, text), public.admin_broadcast_cancel(uuid, text),
  public.admin_broadcast_list(integer), public.admin_broadcast_claim(uuid) to authenticated;
grant execute on function public.native_broadcast_claim_due(), public.native_broadcast_tokens(text, text, integer),
  public.native_broadcast_finish(uuid, integer, integer, text[]) to service_role;
