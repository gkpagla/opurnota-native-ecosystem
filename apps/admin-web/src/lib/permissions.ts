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
  'support.manage',
] as const;

export type AdminPermission = (typeof ADMIN_PERMISSIONS)[number];

export const STAFF_ROLES = ['owner', 'operations', 'finance', 'support', 'viewer'] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export const ROLE_PERMISSIONS: Record<StaffRole, readonly AdminPermission[]> = {
  owner: ADMIN_PERMISSIONS,
  operations: [
    'users.read', 'users.manage', 'rates.read', 'notices.manage', 'flags.manage', 'settings.manage', 'audit.read', 'rewards.read',
    'bookings.read', 'bookings.manage', 'kyc.read', 'kyc.manage', 'payouts.read', 'support.manage',
  ],
  finance: [
    'users.read', 'rates.read', 'rates.manage', 'audit.read', 'rewards.read', 'rewards.manage',
    'bookings.read', 'kyc.read', 'payouts.read', 'payouts.manage', 'wallet.adjust', 'finance.read', 'finance.export',
  ],
  support: ['users.read', 'rates.read', 'bookings.read', 'support.manage'],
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


import { MENUS, type AccessLevel, type MenuDef } from './menu-catalog.generated';
export type { AccessLevel };

/** Tokens such as "m.users:view" / "m.users:edit" ride along in the permission list. */
export function menuTokens(perms: readonly string[]): string[] {
  return perms.filter((p) => p.startsWith('m.'));
}

/** Level of one menu for a permission list. Owners get full access; admins without tokens fall back to the old permissions. */
export function menuLevel(perms: readonly string[], menu: MenuDef): AccessLevel {
  if (perms.includes('staff.manage')) return menu.hasEdit ? 'edit' : 'view';
  const tokens = menuTokens(perms);
  if (tokens.length > 0) {
    if (menu.hasEdit && tokens.includes(`m.${menu.id}:edit`)) return 'edit';
    return tokens.includes(`m.${menu.id}:view`) ? 'view' : 'none';
  }
  if (menu.hasEdit && menu.legacyEdit.length > 0 && menu.legacyEdit.every((p) => perms.includes(p))) return 'edit';
  if (menu.legacyRead.length > 0 && menu.legacyRead.every((p) => perms.includes(p))) return 'view';
  return 'none';
}

/** Levels picked on the Staff page, turned into the tokens the server stores. */
export function levelsToTokens(levels: Record<string, AccessLevel>): string[] {
  const out: string[] = [];
  for (const m of MENUS) {
    const l = levels[m.id] ?? 'none';
    if (l === 'edit' && m.hasEdit) out.push(`m.${m.id}:edit`, `m.${m.id}:view`);
    else if (l !== 'none') out.push(`m.${m.id}:view`);
  }
  return out;
}
