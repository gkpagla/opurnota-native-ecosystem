-- Admin access control. Additive; apply to LIVE only with GK's OK, in one transaction.
-- 1. per-admin section access + disable (admin_core.staff_access), new permission support.manage
-- 2. server-side permission checks on admin RPCs, admin table policies and role changes
-- 3. a backup of every function/policy this file replaces, with admin_core.rollback_access_control()
-- Any function/policy that cannot be patched makes the whole migration fail (nothing is half applied).

-- Empty search_path so saved policy text is fully schema-qualified (restorable from any session). Reset at the end.
set search_path = '';

create schema if not exists admin_core;

create table if not exists admin_core.staff_access (
  user_id uuid primary key references auth.users(id) on delete cascade,
  permissions text[] not null default '{}',
  disabled boolean not null default false,
  disabled_at timestamptz,
  updated_by uuid,
  updated_at timestamptz not null default now()
);
alter table admin_core.staff_access enable row level security;
revoke all on admin_core.staff_access from public, anon, authenticated;

create table if not exists admin_core.access_control_backup (
  kind text not null, name text not null, def text not null,
  saved_at timestamptz not null default now(), primary key (kind, name)
);
revoke all on admin_core.access_control_backup from public, anon, authenticated;

-- ---------- backup of everything replaced below ----------
insert into admin_core.access_control_backup(kind, name, def)
select 'function', p.oid::regprocedure::text, pg_get_functiondef(p.oid)
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where (n.nspname = 'public' and p.proname in (
  'admin_support_inbox','admin_support_resolve','admin_call_request','admin_screen_share_request','admin_screen_share_status','admin_screen_share_end','admin_remove_own_support_message','admin_send_temporary_payment_message',
  'is_admin','admin_permissions','prevent_profile_role_escalation','send_support_message','mark_support_read',
  'admin_save_support_push','set_booking_slot_enabled','process_due_bookings','recover_booking_dues',
  'admin_account_closed','admin_activity_report','admin_adjust_cash','admin_agora_settings',
  'admin_apply_booking_technical_refund','admin_booking_report','admin_cancel_booking','admin_cash_bonus_round',
  'admin_cash_bonus_tiers','admin_cash_requests','admin_cash_set_bonus_tier','admin_cash_summary',
  'admin_cash_summary_range','admin_earnings_summary','admin_group_ledger','admin_group_message','admin_kyc_status',
  'admin_list_users','admin_payout_queue','admin_review_cash','admin_set_account_closed','admin_set_account_suspended',
  'admin_set_cash_rate','admin_set_listener_rate','admin_set_user_blocked','admin_set_user_verified',
  'admin_update_booking_settings','admin_user_activity','admin_user_profile'))
   or (n.nspname = 'admin_core' and p.proname = 'role_permissions')
on conflict (kind, name) do nothing;

insert into admin_core.access_control_backup(kind, name, def)
select 'policy', schemaname || '.' || tablename || '.' || policyname,
  format('alter policy %I on %I.%I %s%s;', policyname, schemaname, tablename,
         case when qual is not null then 'using (' || qual || ')' else '' end,
         case when with_check is not null then ' with check (' || with_check || ')' else '' end)
from pg_policies
where schemaname = 'public' and (coalesce(qual,'') || coalesce(with_check,'')) ilike '%is_admin()%'
on conflict (kind, name) do nothing;

create or replace function admin_core.rollback_access_control() returns void
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in select def from admin_core.access_control_backup where kind = 'function' loop execute r.def; end loop;
  for r in select def from admin_core.access_control_backup where kind = 'policy' loop execute r.def; end loop;
end $$;
revoke all on function admin_core.rollback_access_control() from public, anon, authenticated;

-- ---------- permissions ----------
create or replace function admin_core.role_permissions(p_role text) returns text[]
language sql immutable set search_path = '' as $$
  select case p_role
    when 'owner' then array['users.read','users.manage','rates.read','rates.manage','notices.manage',
      'flags.manage','settings.manage','audit.read','staff.manage','rewards.read','rewards.manage',
      'bookings.read','bookings.manage','kyc.read','kyc.manage','payouts.read','payouts.manage','wallet.adjust',
      'finance.read','finance.export','support.manage']
    when 'operations' then array['users.read','users.manage','rates.read','notices.manage','flags.manage',
      'settings.manage','audit.read','rewards.read','bookings.read','bookings.manage','kyc.read','kyc.manage','payouts.read','support.manage']
    when 'finance' then array['users.read','rates.read','rates.manage','audit.read','rewards.read','rewards.manage',
      'bookings.read','kyc.read','payouts.read','payouts.manage','wallet.adjust','finance.read','finance.export']
    when 'support' then array['users.read','rates.read','bookings.read','support.manage']
    when 'viewer' then array['users.read','rates.read','audit.read','rewards.read','bookings.read','kyc.read','payouts.read','finance.read']
    else array[]::text[]
  end;
$$;
revoke all on function admin_core.role_permissions(text) from public, anon, authenticated;

-- A disabled admin is not an admin anywhere (policies, RPCs).
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  SELECT COALESCE(auth.jwt()->>'aal' = 'aal2', false)
    AND EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
    AND NOT EXISTS (SELECT 1 FROM admin_core.staff_access WHERE user_id = auth.uid() AND disabled);
$$;

-- Owner: everything. Access row: exactly that list (never staff.manage). Role row: that role.
-- Admin with no row once an Owner exists: NO access. Before any Owner exists: owner (unchanged first-run behaviour).
create or replace function public.admin_permissions() returns text[]
language sql stable security definer set search_path = '' as $$
  select case
    when public.is_admin() is distinct from true then array[]::text[]
    when exists (select 1 from admin_core.staff_roles where user_id = auth.uid() and 'owner' = any(roles))
      then admin_core.role_permissions('owner')
    when exists (select 1 from admin_core.staff_access where user_id = auth.uid())
      then coalesce((select array(select p from unnest(a.permissions) p where p <> 'staff.manage')
                     from admin_core.staff_access a where a.user_id = auth.uid()), array[]::text[])
    when not exists (select 1 from admin_core.staff_roles where user_id = auth.uid())
      then case when exists (select 1 from admin_core.staff_roles where 'owner' = any(roles))
                then array[]::text[] else admin_core.role_permissions('owner') end
    else coalesce((select array_agg(distinct permission order by permission)
                   from admin_core.staff_roles s, unnest(s.roles) as r(role),
                        unnest(admin_core.role_permissions(r.role)) as p(permission)
                   where s.user_id = auth.uid()), array[]::text[])
  end;
$$;

-- permission test usable inside row policies and functions
create or replace function public.admin_can(p_permission text) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_admin() is true and p_permission = any(public.admin_permissions());
$$;
revoke all on function public.admin_can(text) from public, anon;
grant execute on function public.admin_can(text) to authenticated;

-- ---------- role changes: only Owner (staff.manage) or service role ----------
create or replace function public.prevent_profile_role_escalation() returns trigger
language plpgsql security definer set search_path = 'public' as $$
begin
  if new.role is distinct from old.role
     and auth.role() is distinct from 'service_role'
     and auth.uid() is not null      -- a signed-in app user; the SQL editor / database owner has no user id
     and not public.admin_can('staff.manage') then
    raise exception 'Only the Owner may change profile roles' using errcode = '42501';
  end if;
  return new;
end $$;

-- ---------- patch existing functions: first body "begin" line gets a permission check ----------
do $$
declare
  m jsonb := '{
   "admin_account_closed":"users.read","admin_activity_report":"finance.read","admin_adjust_cash":"wallet.adjust",
   "admin_agora_settings":"settings.manage","admin_apply_booking_technical_refund":"bookings.manage",
   "admin_booking_report":"bookings.read","admin_cancel_booking":"bookings.manage","admin_cash_bonus_round":"wallet.adjust",
   "admin_cash_bonus_tiers":"finance.read","admin_cash_requests":"payouts.read","admin_cash_set_bonus_tier":"rates.manage",
   "admin_cash_summary":"finance.read","admin_cash_summary_range":"finance.read","admin_earnings_summary":"finance.read",
   "admin_group_ledger":"finance.read","admin_group_message":"notices.manage","admin_kyc_status":"kyc.read",
   "admin_list_users":"users.read","admin_payout_queue":"payouts.read","admin_review_cash":"payouts.manage",
   "admin_set_account_closed":"users.manage","admin_set_account_suspended":"users.manage",
   "admin_set_cash_rate":"rates.manage","admin_set_listener_rate":"rates.manage","admin_set_user_blocked":"users.manage",
   "admin_set_user_verified":"users.manage","admin_update_booking_settings":"rates.manage",
   "admin_user_activity":"users.read","admin_user_profile":"users.read"}';
  k text; r record; def text; newdef text; hits int;
begin
  for k in select jsonb_object_keys(m) loop
    hits := 0;
    for r in select p.oid, l.lanname from pg_proc p join pg_language l on l.oid = p.prolang
             where p.pronamespace = 'public'::regnamespace and p.proname = k loop
      hits := hits + 1;
      if r.lanname <> 'plpgsql' then raise exception 'cannot patch % (language %)', k, r.lanname; end if;
      def := pg_get_functiondef(r.oid);
      if def like '%admin_core.require(''' || (m->>k) || '''%' then continue; end if;
      if (select count(*) from regexp_matches(def, E'\n[ \t]*begin[ \t]*\n', 'gi')) <> 1 then
        raise exception 'cannot patch % (body layout)', k; end if;
      newdef := regexp_replace(def, E'\n([ \t]*begin[ \t]*)\n',
                  E'\n\\1\n  perform admin_core.require(''' || (m->>k) || E''');\n', 'i');
      if newdef = def or position('admin_core.require(''' || (m->>k) in newdef) = 0 then
        raise exception 'patch of % did not apply', k; end if;
      execute newdef;
    end loop;
    if hits = 0 then raise exception 'function % not found', k; end if;
  end loop;
end $$;

-- ---------- support / booking functions that mix user and admin paths ----------
do $$
declare
  m jsonb := '[
   ["send_support_message","public.is_admin()","public.admin_can(''support.manage'')"],
   ["mark_support_read","public.is_admin()","public.admin_can(''support.manage'')"],
   ["admin_save_support_push","public.is_admin()","public.admin_can(''support.manage'')"],
   ["set_booking_slot_enabled","is_admin()","admin_can(''bookings.manage'')"],
   ["process_due_bookings","is_admin()","admin_can(''bookings.manage'')"],
   ["recover_booking_dues","is_admin()","admin_can(''bookings.manage'')"]]';
  e jsonb; oid_ oid; def text; newdef text;
begin
  for e in select jsonb_array_elements(m) loop
    select p.oid into oid_ from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = e->>0;
    if oid_ is null then raise exception 'function % not found', e->>0; end if;
    def := pg_get_functiondef(oid_);
    if def like '%admin_can(%' then continue; end if;
    newdef := replace(def, e->>1, e->>2);
    if newdef = def then raise exception 'patch of % did not apply', e->>0; end if;
    execute newdef;
  end loop;
end $$;


-- ---------- support / call / screen-share RPCs: support.manage; payment-number message: payouts.manage ----------
do $$
declare
  m jsonb := '[
   ["admin_support_inbox","users.read","support.manage"],["admin_support_resolve","users.manage","support.manage"],
   ["admin_call_request","users.manage","support.manage"],["admin_screen_share_request","users.manage","support.manage"],
   ["admin_screen_share_status","users.manage","support.manage"],["admin_screen_share_end","users.manage","support.manage"],
   ["admin_remove_own_support_message","users.manage","support.manage"],
   ["admin_send_temporary_payment_message","users.manage","payouts.manage"]]';
  e jsonb; o oid; def text; newdef text; n int;
begin
  for e in select jsonb_array_elements(m) loop
    n := 0;
    for o in select p.oid from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = e->>0 loop
      n := n + 1;
      def := pg_get_functiondef(o);
      if def like '%admin_core.require(''' || (e->>2) || ''')%' then continue; end if;
      newdef := replace(def, 'admin_core.require(''' || (e->>1) || ''')', 'admin_core.require(''' || (e->>2) || ''')');
      if newdef = def then raise exception 'patch of % did not apply', e->>0; end if;
      execute newdef;
    end loop;
    if n = 0 then raise exception 'function % not found', e->>0; end if;
  end loop;
end $$;

-- ---------- row policies: is_admin() -> the right permission ----------
do $$
declare
  m jsonb := '{
   "booking_audit_log":"bookings.read","booking_due_recoveries":"bookings.read","booking_dues":"bookings.read",
   "booking_ledger":"bookings.read","booking_slots":"bookings.read","bookings":"bookings.read",
   "call_ratings":"users.read","reports":"users.read","listener_work_location":"users.read",
   "cash_dispatches":"finance.read","cash_ledger":"finance.read","cash_wallets":"finance.read",
   "cash_requests":"payouts.read","payout_requests":"payouts.read",
   "topup_requests":"payouts.read","topup_messages":"payouts.manage",
   "group_announcements":"notices.manage","support_messages":"support.manage","support_threads":"support.manage",
   "profiles":"users.manage"}';
  r record; perm text; q text; w text; stmt text; n int := 0;
begin
  for r in select * from pg_policies where schemaname = 'public'
           and (coalesce(qual,'') || coalesce(with_check,'')) ilike '%is_admin()%' loop
    perm := m->>r.tablename;
    if perm is null then raise exception 'no permission mapped for policy %.%', r.tablename, r.policyname; end if;
    -- reads of wallets/ledger/requests are allowed for finance or withdrawal staff too
    q := replace(r.qual, 'is_admin()', 'admin_can(''' || perm || ''')');
    w := replace(r.with_check, 'is_admin()', 'admin_can(''' || perm || ''')');
    if r.tablename in ('cash_wallets','cash_ledger','cash_requests') then
      q := replace(q, 'admin_can(''' || perm || ''')', 'admin_can(''finance.read'') OR public.admin_can(''payouts.read'')');
    end if;
    stmt := format('alter policy %I on %I.%I', r.policyname, r.schemaname, r.tablename)
      || case when q is not null then ' using (' || q || ')' else '' end
      || case when w is not null then ' with check (' || w || ')' else '' end;
    execute stmt; n := n + 1;
  end loop;
  if n = 0 then raise exception 'no admin policies found'; end if;
end $$;
-- qualify unqualified admin_can in the policies just written
-- (admin_can lives in public, which is on every role's search_path)

-- ---------- staff management RPCs ----------
create or replace function public.admin_staff_access_list()
returns table(user_id uuid, nickname text, is_owner boolean, permissions text[], disabled boolean, configured boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform admin_core.require('staff.manage');
  return query
    select p.id, p.nickname,
           coalesce('owner' = any(r.roles), false),
           coalesce(a.permissions, array[]::text[]),
           coalesce(a.disabled, false),
           (a.user_id is not null or r.user_id is not null)
    from public.profiles p
    left join admin_core.staff_roles r on r.user_id = p.id
    left join admin_core.staff_access a on a.user_id = p.id
    where p.role = 'admin' order by p.nickname;
end $$;

create or replace function public.admin_set_staff_access(p_user uuid, p_permissions text[], p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare actor uuid := admin_core.require('staff.manage'); old_p text[];
begin
  if nullif(btrim(p_reason), '') is null or char_length(p_reason) > 500 then
    raise exception 'Reason required' using errcode = '22023'; end if;
  if p_user = actor then raise exception 'You cannot change your own access' using errcode = '22023'; end if;
  if not exists (select 1 from public.profiles where id = p_user and role = 'admin') then
    raise exception 'Admin account not found' using errcode = '22023'; end if;
  if exists (select 1 from unnest(p_permissions) x
             where x <> all (admin_core.role_permissions('owner')) or x = 'staff.manage') then
    raise exception 'Unknown permission' using errcode = '22023'; end if;
  select permissions into old_p from admin_core.staff_access where user_id = p_user for update;
  insert into admin_core.staff_roles(user_id, roles, updated_by) values (p_user, array['viewer'], actor)
    on conflict (user_id) do update set roles = array['viewer'], updated_by = actor, updated_at = now();
  insert into admin_core.staff_access(user_id, permissions, updated_by) values (p_user, p_permissions, actor)
    on conflict (user_id) do update set permissions = excluded.permissions, updated_by = actor, updated_at = now();
  if not ('support.manage' = any(p_permissions)) then
    delete from support_private.admin_push_subscriptions where admin_id = p_user;
  end if;
  perform admin_core.write_audit(actor, 'staff.access_set', 'admin', p_user::text, p_reason,
    to_jsonb(old_p), to_jsonb(p_permissions), 'rpc');
end $$;

-- Disable: blocks access at once, ends every session, stops push notifications.
create or replace function public.admin_set_staff_disabled(p_user uuid, p_disabled boolean, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare actor uuid := admin_core.require('staff.manage');
begin
  if nullif(btrim(p_reason), '') is null or char_length(p_reason) > 500 then
    raise exception 'Reason required' using errcode = '22023'; end if;
  if p_user = actor then raise exception 'You cannot disable yourself' using errcode = '22023'; end if;
  if not exists (select 1 from public.profiles where id = p_user and role = 'admin') then
    raise exception 'Admin account not found' using errcode = '22023'; end if;
  insert into admin_core.staff_access(user_id, disabled, disabled_at, updated_by)
    values (p_user, p_disabled, case when p_disabled then now() end, actor)
    on conflict (user_id) do update set disabled = p_disabled,
      disabled_at = case when p_disabled then now() end, updated_by = actor, updated_at = now();
  if p_disabled then
    delete from auth.sessions where user_id = p_user;
    delete from support_private.admin_push_subscriptions where admin_id = p_user;
  end if;
  perform admin_core.write_audit(actor, case when p_disabled then 'staff.disabled' else 'staff.enabled' end,
    'admin', p_user::text, p_reason, null, to_jsonb(p_disabled), 'rpc');
end $$;

-- Service role only (called by the admin-staff edge function after it checked the Owner).
create or replace function public.admin_staff_seed_noaccess(p_user uuid, p_actor uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into admin_core.staff_access(user_id, permissions, updated_by) values (p_user, array[]::text[], p_actor)
    on conflict (user_id) do nothing;
  perform admin_core.write_audit(p_actor, 'staff.created', 'admin', p_user::text, 'new admin account', null, null, 'rpc');
end $$;

create or replace function public.admin_staff_security_reset(p_user uuid, p_actor uuid, p_reset_mfa boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.profiles where id = p_user and role = 'admin') then
    raise exception 'Admin account not found' using errcode = '22023'; end if;
  delete from auth.sessions where user_id = p_user;
  if p_reset_mfa then delete from auth.mfa_factors where user_id = p_user; end if;
  perform admin_core.write_audit(p_actor, 'staff.security_reset', 'admin', p_user::text,
    case when p_reset_mfa then 'password reset + 2FA reset' else 'password reset' end, null, null, 'rpc');
end $$;

revoke all on function public.admin_staff_access_list() from public, anon;
revoke all on function public.admin_set_staff_access(uuid, text[], text) from public, anon;
revoke all on function public.admin_set_staff_disabled(uuid, boolean, text) from public, anon;
revoke all on function public.admin_staff_seed_noaccess(uuid, uuid) from public, anon, authenticated;
revoke all on function public.admin_staff_security_reset(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.admin_staff_access_list() to authenticated;
grant execute on function public.admin_set_staff_access(uuid, text[], text) to authenticated;
grant execute on function public.admin_set_staff_disabled(uuid, boolean, text) to authenticated;
grant execute on function public.admin_staff_seed_noaccess(uuid, uuid) to service_role;
grant execute on function public.admin_staff_security_reset(uuid, uuid, boolean) to service_role;

reset search_path;
