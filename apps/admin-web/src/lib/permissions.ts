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
  owner: { name: 'মালিক', hint: 'কর্মীদের ভূমিকা দেওয়াসহ সব কাজ' },
  operations: { name: 'পরিচালনা বিভাগ', hint: 'ব্যবহারকারী, নোটিশ, ফিচার সেটিংস, রক্ষণাবেক্ষণ, বুকিং ও পরিচয় যাচাই' },
  finance: { name: 'অর্থ বিভাগ', hint: 'রেট, পুরস্কার, উত্তোলন, ওয়ালেটে জমা, প্রতিবেদন ও নিরীক্ষা' },
  support: { name: 'সহায়তা', hint: 'ব্যবহারকারী, রেট ও বুকিং শুধু দেখতে পারবেন' },
  viewer: { name: 'দর্শক', hint: 'নিরীক্ষা ও প্রতিবেদনসহ শুধু দেখার অনুমতি' },
};

export function isAdminPermission(value: unknown): value is AdminPermission {
  return typeof value === 'string' && (ADMIN_PERMISSIONS as readonly string[]).includes(value);
}

