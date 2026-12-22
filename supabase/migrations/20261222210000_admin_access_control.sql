-- Admin access control: per-section access, disable account, server-side guards.
-- Additive. Apply to LIVE only with GK OK. Rollback: see bottom.

create table if not exists admin_core.staff_access (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  permissions text[] not null default '{}',
  disabled boolean not null default false,
  disabled_at timestamptz,
  updated_by uuid,
  updated_at timestamptz not null default now()
);
alter table admin_core.staff_access enable row level security;
revoke all on admin_core.staff_access from public, anon, authenticated;

-- new permission: support.manage (support chat reply, photo, call user)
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

-- disabled admin is not an admin anywhere (RLS, RPCs)
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  SELECT COALESCE(auth.jwt()->>'aal' = 'aal2', false)
    AND EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
    AND NOT EXISTS (SELECT 1 FROM admin_core.staff_access WHERE user_id = auth.uid() AND disabled);
$$;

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
                then admin_core.role_permissions('viewer') else admin_core.role_permissions('owner') end
    else coalesce((select array_agg(distinct permission order by permission)
                   from admin_core.staff_roles s, unnest(s.roles) as r(role),
                        unnest(admin_core.role_permissions(r.role)) as p(permission)
                   where s.user_id = auth.uid()), array[]::text[])
  end;
$$;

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
  -- not owner: drop owner role, access list decides
  insert into admin_core.staff_roles(user_id, roles, updated_by) values (p_user, array['viewer'], actor)
    on conflict (user_id) do update set roles = array['viewer'], updated_by = actor, updated_at = now();
  insert into admin_core.staff_access(user_id, permissions, updated_by) values (p_user, p_permissions, actor)
    on conflict (user_id) do update set permissions = excluded.permissions, updated_by = actor, updated_at = now();
  perform admin_core.write_audit(actor, 'staff.access_set', 'admin', p_user::text, p_reason,
    to_jsonb(old_p), to_jsonb(p_permissions), 'rpc');
end $$;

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
  perform admin_core.write_audit(actor, case when p_disabled then 'staff.disabled' else 'staff.enabled' end,
    'admin', p_user::text, p_reason, null, to_jsonb(p_disabled), 'rpc');
end $$;

-- server-side guard on existing admin RPCs (only is_admin() today). Idempotent.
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
  r record; def text;
begin
  for r in select p.oid, p.proname, l.lanname from pg_proc p
           join pg_namespace n on n.oid = p.pronamespace join pg_language l on l.oid = p.prolang
           where n.nspname = 'public' and m ? p.proname loop
    def := pg_get_functiondef(r.oid);
    if def like '%admin_core.require%' then continue; end if;
    if r.lanname <> 'plpgsql' then raise notice 'SKIPPED (not plpgsql): %', r.proname; continue; end if;
    def := regexp_replace(def, E'\\mbegin\\M', 'begin' || E'\n  perform admin_core.require(''' || (m->>r.proname) || ''');', 'i');
    execute def;
  end loop;
end $$;

-- ROLLBACK (manual): re-run saved defs from live-backup; drop function admin_staff_access_list/admin_set_staff_access/admin_set_staff_disabled;
-- restore is_admin() and admin_permissions() without staff_access conditions; drop table admin_core.staff_access.

-- new admin starts with no access (called only by the admin-staff edge function, service role)
create or replace function public.admin_staff_seed_noaccess(p_user uuid, p_actor uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into admin_core.staff_access(user_id, permissions, updated_by) values (p_user, array[]::text[], p_actor)
    on conflict (user_id) do nothing;
  perform admin_core.write_audit(p_actor, 'staff.created', 'admin', p_user::text, 'new admin account', null, null, 'rpc');
end $$;
revoke all on function public.admin_staff_seed_noaccess(uuid, uuid) from public, anon, authenticated;
grant execute on function public.admin_staff_seed_noaccess(uuid, uuid) to service_role;
grant execute on function public.admin_staff_access_list() to authenticated;
grant execute on function public.admin_set_staff_access(uuid, text[], text) to authenticated;
grant execute on function public.admin_set_staff_disabled(uuid, boolean, text) to authenticated;
