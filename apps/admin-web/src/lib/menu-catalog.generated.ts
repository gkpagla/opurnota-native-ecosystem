// Generated from the menu list in live-sql/73_menu_access.sql. Keep both in step.
export type AccessLevel = 'none' | 'view' | 'edit';

export interface MenuDef { id: string; label: string; category: string; hasEdit: boolean; legacyRead: string[]; legacyEdit: string[]; routes: string[] }

export const CATEGORIES = [
  { id: 'users', label: 'Users' },
  { id: 'chat', label: 'Chat & support' },
  { id: 'money', label: 'Money' },
  { id: 'app', label: 'App control' },
  { id: 'system', label: 'System' },
] as const;

export const MENUS: MenuDef[] = [
  { id: 'users', label: 'Users & Listeners', category: 'users', hasEdit: true, legacyRead: ['users.read'], legacyEdit: ['users.manage'], routes: ['/users', '/live', '/checkpoint'] },
  { id: 'safety', label: 'Reports & Safety', category: 'users', hasEdit: true, legacyRead: ['users.read'], legacyEdit: ['users.manage'], routes: ['/safety'] },
  { id: 'webguests', label: 'অতিথি', category: 'users', hasEdit: false, legacyRead: ['users.read'], legacyEdit: [], routes: ['/web-guests'] },
  { id: 'feedback', label: 'Session feedback', category: 'users', hasEdit: false, legacyRead: ['users.read'], legacyEdit: [], routes: ['/call-feedback'] },
  { id: 'kyc', label: 'KYC', category: 'users', hasEdit: true, legacyRead: ['kyc.read'], legacyEdit: ['kyc.manage'], routes: ['/kyc'] },
  { id: 'support', label: 'Support chat', category: 'chat', hasEdit: true, legacyRead: ['support.manage'], legacyEdit: ['support.manage'], routes: ['/support'] },
  { id: 'appchat', label: 'App chat', category: 'chat', hasEdit: true, legacyRead: ['users.read'], legacyEdit: ['notices.manage'], routes: ['/app-chat'] },
  { id: 'chathistory', label: 'User Chat History', category: 'chat', hasEdit: false, legacyRead: ['users.manage'], legacyEdit: [], routes: ['/user-chat-history'] },
  { id: 'groupchat', label: 'Group chat', category: 'chat', hasEdit: true, legacyRead: ['settings.manage'], legacyEdit: ['settings.manage'], routes: ['/everyone-story'] },
  { id: 'account', label: 'Main Account & Reports', category: 'money', hasEdit: true, legacyRead: ['finance.read'], legacyEdit: ['finance.export'], routes: ['/account', '/reports'] },
  { id: 'wallet', label: 'Deposit Wallet', category: 'money', hasEdit: true, legacyRead: ['payouts.read'], legacyEdit: ['payouts.manage', 'wallet.adjust'], routes: ['/payouts', '/pay-auto'] },
  { id: 'apppayouts', label: 'App payouts', category: 'money', hasEdit: true, legacyRead: ['payouts.read'], legacyEdit: ['payouts.manage'], routes: ['/app-payouts'] },
  { id: 'refer', label: 'Refer system', category: 'money', hasEdit: true, legacyRead: ['rewards.read'], legacyEdit: ['rewards.manage'], routes: ['/referral-tree', '/rewards'] },
  { id: 'rates', label: 'Rates', category: 'app', hasEdit: true, legacyRead: ['rates.read'], legacyEdit: ['rates.manage'], routes: ['/rates'] },
  { id: 'friendly', label: 'Full Friendly Session', category: 'app', hasEdit: true, legacyRead: ['rates.read'], legacyEdit: ['rates.manage'], routes: ['/full-friendly-session'] },
  { id: 'guestfree', label: 'Guest free mode', category: 'app', hasEdit: true, legacyRead: ['finance.read'], legacyEdit: ['rates.manage'], routes: ['/guest-free-mode'] },
  { id: 'bookings', label: 'Bookings', category: 'app', hasEdit: true, legacyRead: ['bookings.read'], legacyEdit: ['bookings.manage'], routes: ['/bookings'] },
  { id: 'broadcast', label: 'Broadcast', category: 'app', hasEdit: true, legacyRead: ['notices.manage'], legacyEdit: ['notices.manage'], routes: ['/broadcast'] },
  { id: 'notices', label: 'Notice board', category: 'app', hasEdit: true, legacyRead: ['notices.manage'], legacyEdit: ['notices.manage'], routes: ['/notices'] },
  { id: 'popups', label: 'App pop-up', category: 'app', hasEdit: true, legacyRead: ['notices.manage'], legacyEdit: ['notices.manage'], routes: ['/app-popups'] },
  { id: 'agora', label: 'Agora', category: 'system', hasEdit: true, legacyRead: ['settings.manage'], legacyEdit: ['settings.manage'], routes: ['/agora'] },
  { id: 'otp', label: 'SMS OTP', category: 'system', hasEdit: true, legacyRead: ['settings.manage'], legacyEdit: ['settings.manage', 'flags.manage'], routes: ['/otp'] },
  { id: 'recordings', label: 'Session recordings', category: 'system', hasEdit: true, legacyRead: ['settings.manage'], legacyEdit: ['settings.manage'], routes: ['/call-recordings'] },
  { id: 'maintenance', label: 'Maintenance', category: 'system', hasEdit: true, legacyRead: ['settings.manage'], legacyEdit: ['settings.manage'], routes: ['/maintenance'] },
  { id: 'flags', label: 'Feature flags', category: 'system', hasEdit: true, legacyRead: ['flags.manage'], legacyEdit: ['flags.manage'], routes: ['/flags'] },
  { id: 'policies', label: 'Terms & Policies', category: 'system', hasEdit: true, legacyRead: ['settings.manage'], legacyEdit: ['settings.manage'], routes: ['/policies'] },
  { id: 'audit', label: 'Audit log', category: 'system', hasEdit: false, legacyRead: ['audit.read'], legacyEdit: [], routes: ['/audit'] },
];

/** Pages that do not start with their menu's own route. */
const EXTRA_ROUTES: Record<string, string> = { '/live/message': 'broadcast' };

export function menuForPath(pathname: string): string | null {
  let best: { id: string; len: number } | null = null;
  const consider = (route: string, id: string) => {
    if (pathname === route || pathname.startsWith(route + '/')) {
      if (!best || route.length > best.len) best = { id, len: route.length };
    }
  };
  for (const m of MENUS) for (const r of m.routes) consider(r, m.id);
  for (const [r, id] of Object.entries(EXTRA_ROUTES)) consider(r, id);
  return best ? (best as { id: string }).id : null;
}
