/** Mirrors admin_core.role_permissions() in supabase/sandbox/migrations/20261216000000_finance_reports.sql. */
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
  'bookings.read',
  'bookings.manage',
  'kyc.read',
  'kyc.manage',
  'payouts.read',
  'payouts.manage',
  'wallet.adjust',
  'finance.read',
  'finance.export',
] as const;

export type AdminPermission = (typeof ADMIN_PERMISSIONS)[number];

export const STAFF_ROLES = ['owner', 'operations', 'finance', 'support', 'viewer'] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export const ROLE_PERMISSIONS: Record<StaffRole, readonly AdminPermission[]> = {
  owner: ADMIN_PERMISSIONS,
  operations: [
    'users.read', 'users.manage', 'rates.read', 'notices.manage', 'flags.manage', 'settings.manage', 'audit.read', 'rewards.read',
    'bookings.read', 'bookings.manage', 'kyc.read', 'kyc.manage', 'payouts.read',
  ],
  finance: [
    'users.read', 'rates.read', 'rates.manage', 'audit.read', 'rewards.read', 'rewards.manage',
    'bookings.read', 'kyc.read', 'payouts.read', 'payouts.manage', 'wallet.adjust', 'finance.read', 'finance.export',
  ],
  support: ['users.read', 'rates.read', 'bookings.read'],
  viewer: ['users.read', 'rates.read', 'audit.read', 'rewards.read', 'bookings.read', 'kyc.read', 'payouts.read', 'finance.read'],
};

export const ROLE_LABELS: Record<StaffRole, { name: string; hint: string }> = {
  owner: { name: 'Owner', hint: 'All actions including assigning staff roles' },
  operations: { name: 'Operations', hint: 'Users, notices, feature settings, maintenance, bookings and identity verification' },
  finance: { name: 'Finance', hint: 'Rates, rewards, withdrawals, wallet credits, reports and audit' },
  support: { name: 'Support', hint: 'Can only view users, rates and bookings' },
  viewer: { name: 'Viewer', hint: 'View-only access, including audit and reports' },
};

export function isAdminPermission(value: unknown): value is AdminPermission {
  return typeof value === 'string' && (ADMIN_PERMISSIONS as readonly string[]).includes(value);
}

