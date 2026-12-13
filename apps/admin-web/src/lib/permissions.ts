/** Mirrors admin_core.role_permissions() in supabase/sandbox/migrations/20261214010000_admin_rewards_permissions.sql. */
export const ADMIN_PERMISSIONS = [
  'users.read',
  'users.manage',
  'rates.read',
  'rates.manage',
  'notices.manage',
  'flags.manage',
  'settings.manage',
  'audit.read',
  'staff.manage',
  'rewards.read',
  'rewards.manage',
] as const;

export type AdminPermission = (typeof ADMIN_PERMISSIONS)[number];

export const STAFF_ROLES = ['owner', 'operations', 'finance', 'support', 'viewer'] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export const ROLE_PERMISSIONS: Record<StaffRole, readonly AdminPermission[]> = {
  owner: ADMIN_PERMISSIONS,
  operations: ['users.read', 'users.manage', 'rates.read', 'notices.manage', 'flags.manage', 'settings.manage', 'audit.read', 'rewards.read'],
  finance: ['users.read', 'rates.read', 'rates.manage', 'audit.read', 'rewards.read', 'rewards.manage'],
  support: ['users.read', 'rates.read'],
  viewer: ['users.read', 'rates.read', 'audit.read', 'rewards.read'],
};

export const ROLE_LABELS: Record<StaffRole, { name: string; hint: string }> = {
  owner: { name: 'Owner', hint: 'Shob kichu, staff role deya soho' },
  operations: { name: 'Operations', hint: 'User, notice, feature flag, maintenance' },
  finance: { name: 'Finance', hint: 'Rate, reward release/reverse, audit' },
  support: { name: 'Support', hint: 'User ar rate dekha (read-only)' },
  viewer: { name: 'Viewer', hint: 'Shudhu dekha, audit soho' },
};

export function isAdminPermission(value: unknown): value is AdminPermission {
  return typeof value === 'string' && (ADMIN_PERMISSIONS as readonly string[]).includes(value);
}
