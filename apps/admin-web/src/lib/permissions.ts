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


/** Per-section access picker used on the Staff page. "edit" always includes "view". */
export interface AccessSection { id: string; label: string; read: AdminPermission[]; manage: AdminPermission[] }
export const ACCESS_SECTIONS: AccessSection[] = [
  { id: 'users', label: 'Users: view, edit, suspend', read: ['users.read'], manage: ['users.manage'] },
  { id: 'support', label: 'Live chat, photos, calling users', read: [], manage: ['support.manage'] },
  { id: 'wallet', label: 'Deposits, withdrawals, wallets', read: ['payouts.read'], manage: ['payouts.manage', 'wallet.adjust'] },
  { id: 'rates', label: 'Rates, offers, Full Friendly Session', read: ['rates.read'], manage: ['rates.manage'] },
  { id: 'bookings', label: 'Bookings', read: ['bookings.read'], manage: ['bookings.manage'] },
  { id: 'kyc', label: 'KYC', read: ['kyc.read'], manage: ['kyc.manage'] },
  { id: 'rewards', label: 'Rewards and referrals', read: ['rewards.read'], manage: ['rewards.manage'] },
  { id: 'notices', label: 'Notices and broadcast', read: [], manage: ['notices.manage'] },
  { id: 'settings', label: 'Settings, feature flags, maintenance', read: [], manage: ['settings.manage', 'flags.manage'] },
  { id: 'finance', label: 'Accounts and reports (including download)', read: ['finance.read'], manage: ['finance.export'] },
  { id: 'audit', label: 'Audit log', read: ['audit.read'], manage: [] },
];
export type AccessLevel = 'none' | 'view' | 'edit';

export function sectionLevel(perms: readonly string[], s: AccessSection): AccessLevel {
  if (s.manage.length > 0 && s.manage.every((p) => perms.includes(p))) return 'edit';
  if (s.read.length > 0 && s.read.every((p) => perms.includes(p))) return 'view';
  return 'none';
}
export function levelsToPermissions(levels: Record<string, AccessLevel>): AdminPermission[] {
  const out = new Set<AdminPermission>();
  for (const s of ACCESS_SECTIONS) {
    const l = levels[s.id] ?? 'none';
    if (l !== 'none') s.read.forEach((p) => out.add(p));
    if (l === 'edit') s.manage.forEach((p) => out.add(p));
  }
  return [...out];
}
