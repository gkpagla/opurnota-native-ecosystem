-- Screen share on/off switch (admin Maintenance page). Default ON: nothing changes until the admin turns it OFF.
-- OFF: the server refuses new SCREEN-share requests and the apps check for requests every 15 s instead of 3 s.
-- Admin audio calls (admin_call_request, kind 'call') are NOT touched and keep working in both states.
-- Needs 31, 32, 36 (live). Rollback: 62_screen_share_switch_rollback.sql
begin;

-- The switch is a normal feature flag so the apps already receive it with v3_feature_flags (no new app request).
insert into growth.feature_flags (key, enabled, rollout_percent, allowed_roles, min_app_version, kill_switch, description)
values ('support.screen_share', true, 100, array['a','b','admin'], '0.1.0', false,
        'Support screen share (admin to user). Admin audio call is separate and always available.')
on conflict (key) do nothing;

-- Read (null) needs support.manage OR settings.manage. Change needs settings.manage.
create or replace function public.admin_screen_share_enabled(p_enabled boolean default null)
returns boolean language plpgsql security definer set search_path = '' as $$
declare actor uuid; cur boolean;
begin
  if p_enabled is null then
    begin
      actor := admin_core.require('support.manage');
    exception when others then
      actor := admin_core.require('settings.manage');
    end;
  else
    actor := admin_core.require('settings.manage');
  end if;
  select enabled into cur from growth.feature_flags where key = 'support.screen_share';
  if cur is null then raise exception 'unknown_flag' using errcode = '22023'; end if;
  if p_enabled is not null and p_enabled is distinct from cur then
    update growth.feature_flags set enabled = p_enabled, updated_by = actor, updated_at = now() where key = 'support.screen_share';
    perform admin_core.write_audit(actor, 'screen_share.switch', 'setting', 'support.screen_share', 'Screen share on/off',
      jsonb_build_object('enabled', cur), jsonb_build_object('enabled', p_enabled), 'rpc');
    cur := p_enabled;
  end if;
  return cur;
end $$;
revoke all on function public.admin_screen_share_enabled(boolean) from public, anon;
grant execute on function public.admin_screen_share_enabled(boolean) to authenticated;

-- Same as the live function, plus one refusal when the switch is OFF.
create or replace function public.admin_screen_share_request(p_user uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare actor uuid := admin_core.require('support.manage'); r support_private.screen_shares%rowtype; prof record;
begin
  if not coalesce((select enabled from growth.feature_flags where key = 'support.screen_share'), true) then
    raise exception 'screen_share_off' using errcode = '55000'; end if;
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
commit;
