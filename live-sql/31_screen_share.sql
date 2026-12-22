-- Support screen share (with two-way voice). Admin asks, the user must Accept, nothing starts before that.
-- No recording. Request expires in 2 minutes. Share never starts/continues while the user is in a call or booked session.
-- Every request and its outcome is stored in support_private.screen_shares (who, when, accepted/declined/ended by whom) + admin audit log.
-- Rollback: drop the 7 functions below, then drop table support_private.screen_shares.
create table if not exists support_private.screen_shares (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  admin_id uuid not null,
  status text not null default 'requested' check (status in ('requested', 'accepted', 'declined', 'expired', 'ended')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '2 minutes',
  accepted_at timestamptz,
  ended_at timestamptz,
  ended_by text,
  agora_config_id bigint
);
alter table support_private.screen_shares enable row level security;
revoke all on support_private.screen_shares from public, anon, authenticated;
create index if not exists screen_shares_user_open on support_private.screen_shares (user_id) where status in ('requested', 'accepted');

create or replace function support_private.screen_share_busy(p_user uuid) returns boolean
language sql security definer set search_path = '' as $$
  select exists (select 1 from public.cash_dispatches d
           where (d.caller_id = p_user or d.listener_id = p_user)
             and (d.state = 'connected' or (d.state = 'ringing' and d.expires_at > now())))
      or exists (select 1 from booking.bookings b
           where (b.guest_id = p_user or b.listener_id = p_user) and b.status = 'active');
$$;
revoke all on function support_private.screen_share_busy(uuid) from public, anon, authenticated;

create or replace function support_private.screen_share_sweep() returns void
language sql security definer set search_path = '' as $$
  update support_private.screen_shares set status = 'expired', ended_at = now(), ended_by = 'timeout'
   where status = 'requested' and expires_at <= now();
$$;
revoke all on function support_private.screen_share_sweep() from public, anon, authenticated;

create or replace function public.admin_screen_share_request(p_user uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare actor uuid := admin_core.require('users.manage'); r support_private.screen_shares%rowtype; prof record;
begin
  perform support_private.screen_share_sweep();
  select id, role, phone into prof from public.profiles where id = p_user;
  if not found or prof.role not in ('a', 'b') or prof.phone like 'deleted:%' then raise exception 'user_not_found' using errcode = 'P0002'; end if;
  if exists (select 1 from support_private.screen_shares where user_id = p_user and status in ('requested', 'accepted')) then
    raise exception 'already_open' using errcode = '55000'; end if;
  if support_private.screen_share_busy(p_user) then raise exception 'user_in_session' using errcode = '55000'; end if;
  insert into support_private.screen_shares (user_id, admin_id) values (p_user, actor) returning * into r;
  perform admin_core.write_audit(actor, 'screen_share.request', 'profile', p_user::text, 'Support screen share request', null,
    jsonb_build_object('share_id', r.id), 'rpc');
  return jsonb_build_object('id', r.id, 'status', r.status, 'expires_at', r.expires_at);
end $$;

create or replace function public.admin_screen_share_status(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r support_private.screen_shares%rowtype;
begin
  perform admin_core.require('users.manage');
  perform support_private.screen_share_sweep();
  select * into r from support_private.screen_shares where id = p_id;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if r.status = 'accepted' and support_private.screen_share_busy(r.user_id) then
    update support_private.screen_shares set status = 'ended', ended_at = now(), ended_by = 'session_started' where id = p_id
      returning * into r;
  end if;
  return jsonb_build_object('id', r.id, 'status', r.status, 'expires_at', r.expires_at, 'ended_by', r.ended_by);
end $$;

create or replace function public.admin_screen_share_end(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := admin_core.require('users.manage'); r support_private.screen_shares%rowtype;
begin
  update support_private.screen_shares set status = case when status = 'requested' then 'expired' else 'ended' end,
    ended_at = now(), ended_by = 'admin' where id = p_id and status in ('requested', 'accepted') returning * into r;
  if found then
    perform admin_core.write_audit(actor, 'screen_share.end', 'profile', r.user_id::text, 'Support screen share ended', null,
      jsonb_build_object('share_id', r.id), 'rpc');
  end if;
end $$;

create or replace function public.screen_share_pending() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); r support_private.screen_shares%rowtype;
begin
  if me is null then return null; end if;
  perform support_private.screen_share_sweep();
  select * into r from support_private.screen_shares where user_id = me and status in ('requested', 'accepted')
    order by created_at desc limit 1;
  if not found then return null; end if;
  if r.status = 'accepted' and support_private.screen_share_busy(me) then
    update support_private.screen_shares set status = 'ended', ended_at = now(), ended_by = 'session_started' where id = r.id;
    return null;
  end if;
  return jsonb_build_object('id', r.id, 'status', r.status, 'expires_at', r.expires_at);
end $$;

create or replace function public.screen_share_respond(p_id uuid, p_accept boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); r support_private.screen_shares%rowtype;
begin
  if me is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  perform support_private.screen_share_sweep();
  select * into r from support_private.screen_shares where id = p_id and user_id = me and status = 'requested' for update;
  if not found then raise exception 'request_unavailable' using errcode = '55000'; end if;
  if not p_accept then
    update support_private.screen_shares set status = 'declined', ended_at = now(), ended_by = 'user' where id = p_id;
    return jsonb_build_object('status', 'declined');
  end if;
  if support_private.screen_share_busy(me) then raise exception 'user_in_session' using errcode = '55000'; end if;
  update support_private.screen_shares set status = 'accepted', accepted_at = now(),
    agora_config_id = (select id from support_private.agora_configs order by id desc limit 1) where id = p_id;
  return jsonb_build_object('status', 'accepted');
end $$;

create or replace function public.screen_share_end(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update support_private.screen_shares set status = 'ended', ended_at = now(), ended_by = 'user'
   where id = p_id and user_id = auth.uid() and status = 'accepted';
end $$;

-- Used only by the token route (admin worker). Admin uid 1, user uid 2.
create or replace function public.screen_share_context(p_id uuid)
returns table(app_id text, encrypted_certificate text, uid integer, channel text)
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); r support_private.screen_shares%rowtype; who integer;
begin
  if me is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  perform support_private.screen_share_sweep();
  select * into r from support_private.screen_shares where id = p_id and status = 'accepted';
  if not found then raise exception 'share_unavailable' using errcode = '55000'; end if;
  if me = r.user_id then who := 2;
  elsif me = r.admin_id then perform admin_core.require('users.manage'); who := 1;
  else raise exception 'share_unavailable' using errcode = '42501'; end if;
  if support_private.screen_share_busy(r.user_id) then
    update support_private.screen_shares set status = 'ended', ended_at = now(), ended_by = 'session_started' where id = p_id;
    raise exception 'user_in_session' using errcode = '55000';
  end if;
  return query select c.app_id, c.encrypted_certificate, who, 'ss-' || r.id::text
    from support_private.agora_configs c where c.id = r.agora_config_id;
end $$;

revoke all on function public.admin_screen_share_request(uuid), public.admin_screen_share_status(uuid),
  public.admin_screen_share_end(uuid), public.screen_share_pending(), public.screen_share_respond(uuid, boolean),
  public.screen_share_end(uuid), public.screen_share_context(uuid) from public, anon;
grant execute on function public.admin_screen_share_request(uuid), public.admin_screen_share_status(uuid),
  public.admin_screen_share_end(uuid), public.screen_share_pending(), public.screen_share_respond(uuid, boolean),
  public.screen_share_end(uuid), public.screen_share_context(uuid) to authenticated;
