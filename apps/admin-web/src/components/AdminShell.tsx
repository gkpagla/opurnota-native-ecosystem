'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import {
  Banknote,
  Wallet,
  Bell,
  Megaphone,
  CalendarClock,
  ChartColumn,
  ClipboardList,
  FileText,
  Flag,
  Gift,
  IdCard,
  LayoutDashboard,
  LogOut,
  Menu,
  ShieldAlert,
  ShieldCheck,
  Tags,
  Users,
  Wrench,
  X,
  MessageSquareLock,
  MessagesSquare,
  ThumbsUp,
  MessageCircle,
  PhoneCall,
} from 'lucide-react';
import { useAdminSession } from '../lib/admin-session';
import type { AdminPermission } from '../lib/permissions';
import { adminEnvironment } from '../lib/supabase';
import { Badge, Button, cx } from '../ui/primitives';
import { ThemeToggle } from '../ui/theme';

interface NavItem {
  href: string;
  label: string;
  Icon: typeof Users;
  permission?: AdminPermission;
  children?: { href: string; label: string }[];
}

const NAV: NavItem[] = [
  { href: '/', label: 'Dashboard', Icon: LayoutDashboard },
  { href: '/users', label: 'Users & Listeners', Icon: Users, permission: 'users.read' },
  { href: '/guest-free-mode', label: 'Guest ফ্রি মোড', Icon: Gift, permission: 'finance.read' },
  { href: '/rates', label: 'Rates', Icon: Tags, permission: 'rates.read' },
  { href: '/full-friendly-session', label: 'Full Friendly Session', Icon: Gift, permission: 'rates.read' },
  { href: '/broadcast', label: 'Broadcast', Icon: Megaphone, permission: 'notices.manage' },
  { href: '/app-popups', label: 'অ্যাপ পপ-আপ', Icon: Bell, permission: 'notices.manage' },
  { href: '/notices', label: 'Notice board', Icon: Bell, permission: 'notices.manage' },
  { href: '/bookings', label: 'Bookings', Icon: CalendarClock, permission: 'bookings.read' },
  { href: '/kyc', label: 'KYC', Icon: IdCard, permission: 'kyc.read' },
  { href: '/payouts', label: 'Deposit Wallet', Icon: Banknote, permission: 'payouts.read' },
  { href: '/app-payouts', label: 'App payouts', Icon: Wallet, permission: 'payouts.read' },
  { href: '/account', label: 'Main Account', Icon: ChartColumn, permission: 'finance.read', children: [
    { href: '/account', label: 'Overview' }, { href: '/account/profit', label: 'Profit & Loss' }, { href: '/account/income', label: 'Platform income' }, { href: '/account/expenses', label: 'All expenses' }, { href: '/account/flow', label: 'Money in & out' }, { href: '/account/withdraw', label: 'Withdrawals' }, { href: '/account/balances', label: 'Available balance' }, { href: '/account/balance', label: 'Admin balance' }, { href: '/account/monthly', label: 'Monthly expenses' },
    { href: '/account/daily', label: 'Daily expenses' }, { href: '/account/owed', label: 'Money owed' }, { href: '/reports', label: 'Reports & CSV' } ] },
  { href: '/referral-tree', label: 'রেফার সিস্টেম', Icon: Gift, permission: 'rewards.read' },
  { href: '/flags', label: 'Feature flags', Icon: Flag, permission: 'flags.manage' },
  { href: '/otp', label: 'SMS OTP', Icon: MessageSquareLock, permission: 'settings.manage' },
  { href: '/agora', label: 'Agora settings', Icon: PhoneCall, permission: 'settings.manage' },
  { href: '/call-recordings', label: 'Call Recordings', Icon: PhoneCall, permission: 'settings.manage' },
  { href: '/maintenance', label: 'Maintenance', Icon: Wrench, permission: 'settings.manage' },
  { href: '/policies', label: 'Terms & Policies', Icon: FileText, permission: 'settings.manage' },
  { href: '/safety', label: 'Reports & Safety', Icon: ShieldAlert, permission: 'users.read' },
  { href: '/call-feedback', label: 'Call feedback', Icon: ThumbsUp, permission: 'users.read' },
  { href: '/support', label: 'সাপোর্ট চ্যাট', Icon: MessageCircle, permission: 'support.manage' },
  { href: '/user-chat-history', label: 'User Chat History', Icon: MessageSquareLock, permission: 'users.manage' },
  { href: '/everyone-story', label: 'সবাই মিলে গল্প', Icon: MessagesSquare, permission: 'settings.manage' },
  { href: '/app-chat', label: 'App chat', Icon: MessagesSquare, permission: 'users.read' },
  { href: '/audit', label: 'Audit log', Icon: ClipboardList, permission: 'audit.read' },
  { href: '/staff', label: 'Staff / Admin', Icon: ShieldCheck, permission: 'staff.manage' },
];

export function AdminShell({ children }: { children: ReactNode }) {
  const { status, profile, can, signOut } = useAdminSession();
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    if (status === 'signed_out' || status === 'needs_mfa' || status === 'not_admin' || status === 'unconfigured') {
      router.replace('/login');
    }
  }, [status, router]);

  useEffect(() => setMenuOpen(false), [pathname]);
  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setMenuOpen(false); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [menuOpen]);

  if (status !== 'ready') {
    return (
      <main className="grid min-h-screen place-items-center">
        <p role="status" className="text-sm text-ink-soft">Checking account…</p>
      </main>
    );
  }

  const items = NAV.filter((item) => !item.permission || can(item.permission));

  const nav = (
    <nav aria-label="Admin" className="grid min-h-0 flex-1 content-start gap-1 overflow-y-auto pr-1">
      {items.map(({ href, label, Icon, children: subs }) => {
        const inGroup = subs ? subs.some((x) => pathname === x.href || pathname.startsWith(x.href + '/')) : false;
        const active = subs ? inGroup : href === '/' ? pathname === '/' : (pathname === href || pathname.startsWith(href + '/'));
        const link = (
          <Link
            key={href}
            href={href}
            aria-current={active && !subs ? 'page' : undefined}
            className={cx(
              'flex items-center gap-3 rounded-2xl px-3 py-2.5 text-sm font-semibold transition',
              active ? 'bg-[#2DD4BF] text-[#0B1926] shadow-lg shadow-[#2DD4BF]/20' : 'text-white/75 hover:bg-white/10 hover:text-white',
            )}
          >
            <Icon size={18} aria-hidden />
            {label}
          </Link>
        );
        if (!subs) return link;
        return (
          <div key={href} className="grid gap-1">
            {link}
            {inGroup && (
              <div className="ml-6 grid gap-0.5 border-l border-white/20 pl-2">
                {subs.map((x) => {
                  const on = pathname === x.href;
                  return <Link key={x.href} href={x.href} className={cx('rounded-xl px-3 py-2 text-[13px] font-semibold', on ? 'bg-white/15 text-white' : 'text-white/65 hover:text-white')}>{x.label}</Link>;
                })}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[16rem_minmax(0,1fr)]">
      <aside
        className={cx(
          'fixed inset-y-0 left-0 z-40 w-64 flex-col bg-gradient-to-b from-[#0B1926] to-[#103542] p-4 text-white lg:sticky lg:top-0 lg:flex lg:h-screen',
          menuOpen ? 'flex' : 'hidden',
        )}
      >
        <div className="mb-6 flex items-center justify-between gap-2 px-2">
          <Link href="/" className="flex items-center gap-2">
            <img src="/opurnota-logo.webp" alt="Opurnota" className="h-9 w-auto rounded-lg bg-white/95 p-0.5" />
            <span className="text-sm font-bold text-[#F2C96B]">Admin</span>
          </Link>
          <button type="button" className="lg:hidden" aria-label="Close menu" onClick={() => setMenuOpen(false)}>
            <X size={20} />
          </button>
        </div>
        {nav}
        <div className="mt-4 shrink-0 rounded-xl bg-white/10 p-3 text-xs text-white/80">
          <p className="font-semibold text-white">{profile?.nickname}</p>
          <p>Admin · MFA on</p>
        </div>
      </aside>
      {menuOpen && <div className="fixed inset-0 z-30 bg-brand-ocean/50 lg:hidden" onClick={() => setMenuOpen(false)} />}

      <div className="min-w-0">
        <header className="sticky top-0 z-20 flex items-center gap-3 m-3 rounded-3xl border border-line bg-surface/80 px-4 py-2.5 shadow-card backdrop-blur sm:mx-6">
          <button
            type="button"
            className="inline-flex size-10 items-center justify-center rounded-xl border border-line lg:hidden"
            aria-label="Open menu" aria-expanded={menuOpen}
            onClick={() => setMenuOpen(true)}
          >
            <Menu size={18} />
          </button>
          <Badge tone={adminEnvironment === 'production' ? 'danger' : 'warn'}>
            {adminEnvironment === 'production' ? 'PRODUCTION' : 'SANDBOX'}
          </Badge>
          <div className="ml-auto flex items-center gap-2">
            <ThemeToggle />
            <Button variant="ghost" onClick={() => void signOut()} aria-label="Sign out">
              <LogOut size={16} aria-hidden />
              <span className="hidden sm:inline">Sign out</span>
            </Button>
          </div>
        </header>
        <main className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:py-8">{children}</main>
      </div>
    </div>
  );
}

/** Wraps a page that needs one permission. */
export function RequirePermission({ permission, children }: { permission: AdminPermission; children: ReactNode }) {
  const { can } = useAdminSession();
  if (!can(permission)) {
    return (
      <p role="alert" className="rounded-xl border border-danger-line bg-danger-soft px-4 py-3 text-sm text-danger-ink">
        You do not have permission ({permission}) for this page. Ask an Owner.
      </p>
    );
  }
  return <>{children}</>;
}


