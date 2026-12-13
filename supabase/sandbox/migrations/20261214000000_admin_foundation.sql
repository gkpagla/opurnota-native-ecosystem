-- Admin foundation (step 4): RBAC, maintenance mode, audit log, and the public runtime config read model.
--
-- Feature flags and Terms live in the V3 growth schema (PR 8: growth.feature_flags, growth.policy_documents),
-- the single store for both. This migration reads them only if they exist, so PR 7 and PR 8 can merge in either order.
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

create table admin_core.app_settings (
  key text primary key check (key in ('maintenance')),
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
  ('maintenance', '{"enabled": false, "roles": ["a", "b"], "message": ""}', '00000000-0000-0000-0000-000000000000');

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

-- App settings: maintenance mode ---------------------------------------------------------------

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
language plpgsql stable security definer set search_path to '' as $$
declare
  flags jsonb := '{}'::jsonb;
  terms integer;
begin
  if to_regclass('growth.feature_flags') is not null then
    execute $q$
      select coalesce(jsonb_object_agg(key, jsonb_build_object(
        'enabled', enabled, 'rolloutPercent', rollout_percent, 'allowedRoles', to_jsonb(allowed_roles),
        'minAppVersion', min_app_version, 'killSwitch', kill_switch)), '{}'::jsonb)
      from growth.feature_flags $q$ into flags;
  end if;
  if to_regclass('growth.policy_documents') is not null then
    execute $q$ select max(version) from growth.policy_documents where doc = 'terms' and published_at is not null $q$ into terms;
  end if;
  return jsonb_build_object(
    'flags', flags,
    'maintenance', (select value from admin_core.app_settings where key = 'maintenance'),
    'termsVersion', terms
  );
end;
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

-- Newest first across admin_core.audit_log and, when present, growth.audit_log (V3 RPCs).
-- Cursor is (created_at, cursor_key) of the last row of the previous page.
create function public.admin_audit_log(
  p_before_at timestamptz default null, p_before_key text default null, p_limit integer default 50
)
returns table(cursor_key text, actor_id uuid, actor_name text, action text, target_type text, target_id text,
              reason text, before_value jsonb, after_value jsonb, source text, created_at timestamptz)
language plpgsql stable security definer set search_path to '' as $$
declare
  growth_rows text := '';
begin
  perform admin_core.require('audit.read');
  if to_regclass('growth.audit_log') is not null then
    growth_rows := $q$
      union all
      select 'growth:' || lpad(g.id::text, 19, '0'), g.actor_id, g.action, 'growth', g.target, g.reason,
             g.details -> 'from', case when g.details ? 'to' then g.details -> 'to' else g.details end, 'growth', g.created_at
      from growth.audit_log g $q$;
  end if;
  return query execute format($q$
    select e.k, e.actor, p.nickname, e.act, e.ttype, e.tid, e.why, e.bv, e.av, e.src, e.at
    from (
      select 'admin:' || lpad(a.id::text, 19, '0') as k, a.actor_id as actor, a.action as act, a.target_type as ttype,
             a.target_id as tid, a.reason as why, a.before_value as bv, a.after_value as av, a.source as src, a.created_at as at
      from admin_core.audit_log a
      %s
    ) e left join public.profiles p on p.id = e.actor
    where $1 is null or (e.at, e.k) < ($1, coalesce($2, ''))
    order by e.at desc, e.k desc
    limit $3 $q$, growth_rows)
  using p_before_at, p_before_key, least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$$;

-- Grants -----------------------------------------------------------------------------------------

revoke all on all tables in schema admin_core from public, anon, authenticated;
revoke all on all functions in schema admin_core from public, anon, authenticated;
revoke all on function public.admin_permissions() from public, anon;
revoke all on function public.admin_set_app_setting(text, jsonb, text) from public, anon;
revoke all on function public.admin_staff_list() from public, anon;
revoke all on function public.admin_set_staff_roles(uuid, text[], text) from public, anon;
revoke all on function public.admin_record_audit(text, text, text, text, jsonb, jsonb) from public, anon;
revoke all on function public.admin_audit_log(timestamptz, text, integer) from public, anon;
revoke all on function public.app_runtime_config() from public;

grant execute on function public.admin_permissions() to authenticated;
grant execute on function public.admin_set_app_setting(text, jsonb, text) to authenticated;
grant execute on function public.admin_staff_list() to authenticated;
grant execute on function public.admin_set_staff_roles(uuid, text[], text) to authenticated;
grant execute on function public.admin_record_audit(text, text, text, text, jsonb, jsonb) to authenticated;
grant execute on function public.admin_audit_log(timestamptz, text, integer) to authenticated;
grant execute on function public.app_runtime_config() to anon, authenticated;
