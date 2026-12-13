-- Admin foundation (step 4): RBAC, feature flags, app settings (maintenance, terms version), audit log.
--
-- SANDBOX ONLY. Do not apply to production without GK's explicit approval for this migration.
-- Additive only: creates the new schema admin_core and new public RPCs. It does not alter any
-- existing table, policy, grant or function. Live call, wallet, rate and payout rules are untouched.
--
-- Access model
-- * Every RPC first requires public.is_admin() (role admin + MFA aal2), same as the live admin.
-- * admin_core.staff_roles narrows what an admin can do in the NEW admin panel and NEW RPCs.
--   An admin with no row keeps full access (today's live behaviour), so nothing changes until the
--   owner assigns roles. Live RPCs (rates, suspension, announcements) still only check is_admin().
-- * audit_log is append-only: no UPDATE/DELETE/TRUNCATE for anyone, enforced by trigger.

create schema if not exists admin_core;
revoke all on schema admin_core from public, anon, authenticated;

create table admin_core.staff_roles (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  roles text[] not null check (
    cardinality(roles) between 1 and 5
    and roles <@ array['owner', 'operations', 'finance', 'support', 'viewer']::text[]
  ),
  updated_by uuid not null,
  updated_at timestamptz not null default now()
);

create table admin_core.feature_flags (
  key text primary key check (key ~ '^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$' and char_length(key) <= 80),
  enabled boolean not null default false,
  rollout_percent integer not null default 100 check (rollout_percent between 0 and 100),
  allowed_roles text[] not null default array['a', 'b', 'admin']::text[] check (
    cardinality(allowed_roles) >= 1 and allowed_roles <@ array['a', 'b', 'admin']::text[]
  ),
  min_app_version text not null default '0.1.0' check (min_app_version ~ '^\d{1,3}\.\d{1,3}\.\d{1,3}$'),
  kill_switch boolean not null default false,
  updated_by uuid not null,
  updated_at timestamptz not null default now()
);

create table admin_core.app_settings (
  key text primary key check (key in ('maintenance', 'terms_version')),
  value jsonb not null,
  updated_by uuid not null,
  updated_at timestamptz not null default now()
);

create table admin_core.audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid not null,
  action text not null check (char_length(action) between 3 and 80),
  target_type text not null check (char_length(target_type) between 2 and 40),
  target_id text,
  reason text check (reason is null or char_length(reason) <= 500),
  before_value jsonb,
  after_value jsonb,
  source text not null check (source in ('rpc', 'client')),
  created_at timestamptz not null default now()
);
create index audit_log_created_idx on admin_core.audit_log (created_at desc, id desc);
create index audit_log_target_idx on admin_core.audit_log (target_type, target_id);

create function admin_core.block_audit_change() returns trigger
language plpgsql set search_path to '' as $$
begin
  raise exception 'Audit log is append-only' using errcode = '42501';
end;
$$;
create trigger audit_log_append_only before update or delete on admin_core.audit_log
  for each row execute function admin_core.block_audit_change();
create trigger audit_log_no_truncate before truncate on admin_core.audit_log
  for each statement execute function admin_core.block_audit_change();

insert into admin_core.app_settings(key, value, updated_by) values
  ('maintenance', '{"enabled": false, "roles": ["a", "b"], "message": ""}', '00000000-0000-0000-0000-000000000000'),
  ('terms_version', '{"version": "2026-12-01", "effective_at": null}', '00000000-0000-0000-0000-000000000000');

-- Permission check -------------------------------------------------------------------------------

create function admin_core.role_permissions(p_role text) returns text[]
language sql immutable set search_path to '' as $$
  select case p_role
    when 'owner' then array['users.read', 'users.manage', 'rates.read', 'rates.manage', 'notices.manage',
                            'flags.manage', 'settings.manage', 'audit.read', 'staff.manage']
    when 'operations' then array['users.read', 'users.manage', 'rates.read', 'notices.manage',
                                 'flags.manage', 'settings.manage', 'audit.read']
    when 'finance' then array['users.read', 'rates.read', 'rates.manage', 'audit.read']
    when 'support' then array['users.read', 'rates.read']
    when 'viewer' then array['users.read', 'rates.read', 'audit.read']
    else array[]::text[]
  end;
$$;

create function public.admin_permissions() returns text[]
language sql stable security definer set search_path to '' as $$
  select case
    when public.is_admin() is distinct from true then array[]::text[]
    when not exists (select 1 from admin_core.staff_roles where user_id = auth.uid())
      then admin_core.role_permissions('owner')
    else coalesce((
      select array_agg(distinct permission order by permission)
      from admin_core.staff_roles s,
           unnest(s.roles) as r(role),
           unnest(admin_core.role_permissions(r.role)) as p(permission)
      where s.user_id = auth.uid()
    ), array[]::text[])
  end;
$$;

create function admin_core.require(p_permission text) returns uuid
language plpgsql stable security definer set search_path to '' as $$
begin
  if public.is_admin() is distinct from true then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
  if not (p_permission = any(public.admin_permissions())) then
    raise exception 'Permission % required', p_permission using errcode = '42501';
  end if;
  return auth.uid();
end;
$$;

create function admin_core.write_audit(
  p_actor uuid, p_action text, p_target_type text, p_target_id text, p_reason text,
  p_before jsonb, p_after jsonb, p_source text
) returns void
language sql security definer set search_path to '' as $$
  insert into admin_core.audit_log(actor_id, action, target_type, target_id, reason, before_value, after_value, source)
  values (p_actor, p_action, p_target_type, p_target_id, nullif(btrim(p_reason), ''), p_before, p_after, p_source);
$$;

-- Feature flags ----------------------------------------------------------------------------------

create function public.admin_set_feature_flag(
  p_key text, p_enabled boolean, p_rollout_percent integer, p_allowed_roles text[],
  p_min_app_version text, p_kill_switch boolean, p_reason text
) returns void
language plpgsql security definer set search_path to '' as $$
declare
  actor uuid := admin_core.require('flags.manage');
  old_row admin_core.feature_flags%rowtype;
  new_row admin_core.feature_flags%rowtype;
begin
  if nullif(btrim(p_reason), '') is null or char_length(p_reason) > 500 then
    raise exception 'Reason required' using errcode = '22023';
  end if;
  select * into old_row from admin_core.feature_flags where key = p_key for update;
  insert into admin_core.feature_flags as f(key, enabled, rollout_percent, allowed_roles, min_app_version, kill_switch, updated_by)
  values (p_key, p_enabled, p_rollout_percent, p_allowed_roles, p_min_app_version, p_kill_switch, actor)
  on conflict (key) do update set
    enabled = excluded.enabled, rollout_percent = excluded.rollout_percent,
    allowed_roles = excluded.allowed_roles, min_app_version = excluded.min_app_version,
    kill_switch = excluded.kill_switch, updated_by = actor, updated_at = now()
  returning * into new_row;
  perform admin_core.write_audit(actor, 'feature_flag.set', 'feature_flag', p_key, p_reason,
    case when old_row.key is null then null
      else to_jsonb(old_row) - 'updated_by' - 'updated_at' end,
    to_jsonb(new_row) - 'updated_by' - 'updated_at', 'rpc');
end;
$$;

-- App settings: maintenance mode and terms version ----------------------------------------------

create function public.admin_set_app_setting(p_key text, p_value jsonb, p_reason text) returns void
language plpgsql security definer set search_path to '' as $$
declare
  actor uuid := admin_core.require('settings.manage');
  old_value jsonb;
begin
  if nullif(btrim(p_reason), '') is null or char_length(p_reason) > 500 then
    raise exception 'Reason required' using errcode = '22023';
  end if;
  if p_key = 'maintenance' then
    if jsonb_typeof(p_value->'enabled') <> 'boolean'
       or jsonb_typeof(p_value->'roles') <> 'array'
       or jsonb_typeof(p_value->'message') <> 'string'
       or char_length(p_value->>'message') > 500
       or exists (select 1 from jsonb_array_elements_text(p_value->'roles') r where r not in ('a', 'b'))
       or (select count(*) from jsonb_object_keys(p_value)) <> 3 then
      raise exception 'Invalid maintenance value' using errcode = '22023';
    end if;
  elsif p_key = 'terms_version' then
    if jsonb_typeof(p_value->'version') <> 'string'
       or (p_value->>'version') !~ '^\d{4}-\d{2}-\d{2}(\.\d{1,2})?$'
       or (select count(*) from jsonb_object_keys(p_value)) <> 2
       or not (p_value ? 'effective_at') then
      raise exception 'Invalid terms version value' using errcode = '22023';
    end if;
  else
    raise exception 'Unknown setting' using errcode = '22023';
  end if;
  select value into old_value from admin_core.app_settings where key = p_key for update;
  update admin_core.app_settings set value = p_value, updated_by = actor, updated_at = now() where key = p_key;
  perform admin_core.write_audit(actor, 'app_setting.set', 'app_setting', p_key, p_reason, old_value, p_value, 'rpc');
end;
$$;

-- Read model for apps (Guest, Listener, Admin). Safe for anon: no user data. -------------------

create function public.app_runtime_config() returns jsonb
language sql stable security definer set search_path to '' as $$
  select jsonb_build_object(
    'flags', coalesce((
      select jsonb_object_agg(key, jsonb_build_object(
        'enabled', enabled, 'rolloutPercent', rollout_percent, 'allowedRoles', to_jsonb(allowed_roles),
        'minAppVersion', min_app_version, 'killSwitch', kill_switch))
      from admin_core.feature_flags), '{}'::jsonb),
    'maintenance', (select value from admin_core.app_settings where key = 'maintenance'),
    'termsVersion', (select value from admin_core.app_settings where key = 'terms_version')
  );
$$;

-- Staff roles (RBAC) -----------------------------------------------------------------------------

create function public.admin_staff_list() returns table(user_id uuid, nickname text, roles text[], updated_at timestamptz)
language plpgsql stable security definer set search_path to '' as $$
begin
  perform admin_core.require('users.read');
  return query
    select p.id, p.nickname, coalesce(s.roles, array['owner']::text[]), s.updated_at
    from public.profiles p left join admin_core.staff_roles s on s.user_id = p.id
    where p.role = 'admin' order by p.nickname;
end;
$$;

create function public.admin_set_staff_roles(p_user uuid, p_roles text[], p_reason text) returns void
language plpgsql security definer set search_path to '' as $$
declare
  actor uuid := admin_core.require('staff.manage');
  old_roles text[];
begin
  if nullif(btrim(p_reason), '') is null or char_length(p_reason) > 500 then
    raise exception 'Reason required' using errcode = '22023';
  end if;
  if not exists (select 1 from public.profiles where id = p_user and role = 'admin') then
    raise exception 'Admin account not found' using errcode = '22023';
  end if;
  if p_user = actor and not ('owner' = any(p_roles)) then
    raise exception 'You cannot remove your own owner role' using errcode = '22023';
  end if;
  select roles into old_roles from admin_core.staff_roles where user_id = p_user for update;
  insert into admin_core.staff_roles(user_id, roles, updated_by) values (p_user, p_roles, actor)
  on conflict (user_id) do update set roles = excluded.roles, updated_by = actor, updated_at = now();
  perform admin_core.write_audit(actor, 'staff.roles_set', 'admin', p_user::text, p_reason,
    to_jsonb(old_roles), to_jsonb(p_roles), 'rpc');
end;
$$;

-- Audit log --------------------------------------------------------------------------------------

-- Records an action the admin panel performed through an existing live RPC (suspension, rate,
-- announcement). Live RPCs are not modified, so these entries come from the client (source 'client').
create function public.admin_record_audit(
  p_action text, p_target_type text, p_target_id text, p_reason text, p_before jsonb, p_after jsonb
) returns void
language plpgsql security definer set search_path to '' as $$
begin
  if public.is_admin() is distinct from true then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
  if p_action not in ('account.suspend', 'account.unsuspend', 'account.verify', 'account.unverify',
                      'rate.customer_set', 'rate.listener_set', 'notice.publish') then
    raise exception 'Unknown audit action' using errcode = '22023';
  end if;
  perform admin_core.write_audit(auth.uid(), p_action, p_target_type, p_target_id, p_reason, p_before, p_after, 'client');
end;
$$;

create function public.admin_audit_log(p_before_id bigint default null, p_limit integer default 50)
returns table(id bigint, actor_id uuid, actor_name text, action text, target_type text, target_id text,
              reason text, before_value jsonb, after_value jsonb, source text, created_at timestamptz)
language plpgsql stable security definer set search_path to '' as $$
begin
  perform admin_core.require('audit.read');
  return query
    select a.id, a.actor_id, p.nickname, a.action, a.target_type, a.target_id, a.reason,
           a.before_value, a.after_value, a.source, a.created_at
    from admin_core.audit_log a left join public.profiles p on p.id = a.actor_id
    where p_before_id is null or a.id < p_before_id
    order by a.id desc
    limit least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$$;

-- Grants -----------------------------------------------------------------------------------------

revoke all on all tables in schema admin_core from public, anon, authenticated;
revoke all on all functions in schema admin_core from public, anon, authenticated;
revoke all on function public.admin_permissions() from public, anon;
revoke all on function public.admin_set_feature_flag(text, boolean, integer, text[], text, boolean, text) from public, anon;
revoke all on function public.admin_set_app_setting(text, jsonb, text) from public, anon;
revoke all on function public.admin_staff_list() from public, anon;
revoke all on function public.admin_set_staff_roles(uuid, text[], text) from public, anon;
revoke all on function public.admin_record_audit(text, text, text, text, jsonb, jsonb) from public, anon;
revoke all on function public.admin_audit_log(bigint, integer) from public, anon;
revoke all on function public.app_runtime_config() from public;

grant execute on function public.admin_permissions() to authenticated;
grant execute on function public.admin_set_feature_flag(text, boolean, integer, text[], text, boolean, text) to authenticated;
grant execute on function public.admin_set_app_setting(text, jsonb, text) to authenticated;
grant execute on function public.admin_staff_list() to authenticated;
grant execute on function public.admin_set_staff_roles(uuid, text[], text) to authenticated;
grant execute on function public.admin_record_audit(text, text, text, text, jsonb, jsonb) to authenticated;
grant execute on function public.admin_audit_log(bigint, integer) to authenticated;
grant execute on function public.app_runtime_config() to anon, authenticated;
