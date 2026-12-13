-- Adds reward permissions to the admin RBAC (follows 20261214000000_admin_foundation.sql).
-- SANDBOX ONLY until GK approves. Additive: only replaces admin_core.role_permissions().
--
-- rewards.read   : see reward ledger, referrals, task rewards and reward settings.
-- rewards.manage : set task rewards and reward settings, approve/reject tasks, reverse,
--                  release due rewards, settle referrals.
-- Finance permission stays separate (GK rule): only owner and finance can move reward money.
-- Note: the V3 RPCs (PR 8) themselves check public.is_admin() (MFA admin); this narrows the admin panel.

create or replace function admin_core.role_permissions(p_role text) returns text[]
language sql immutable set search_path to '' as $$
  select case p_role
    when 'owner' then array['users.read', 'users.manage', 'rates.read', 'rates.manage', 'notices.manage',
                            'flags.manage', 'settings.manage', 'audit.read', 'staff.manage',
                            'rewards.read', 'rewards.manage']
    when 'operations' then array['users.read', 'users.manage', 'rates.read', 'notices.manage',
                                 'flags.manage', 'settings.manage', 'audit.read', 'rewards.read']
    when 'finance' then array['users.read', 'rates.read', 'rates.manage', 'audit.read',
                              'rewards.read', 'rewards.manage']
    when 'support' then array['users.read', 'rates.read']
    when 'viewer' then array['users.read', 'rates.read', 'audit.read', 'rewards.read']
    else array[]::text[]
  end;
$$;
revoke all on function admin_core.role_permissions(text) from public, anon, authenticated;
