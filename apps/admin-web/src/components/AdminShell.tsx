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
}

const NAV: NavItem[] = [
  { href: '/', label: "ড্যাশবোর্ড", Icon: LayoutDashboard },
  { href: '/users', label: "ব্যবহারকারী ও শ্রোতা", Icon: Users, permission: 'users.read' },
  { href: '/rates', label: "রেট", Icon: Tags, permission: 'rates.read' },
  { href: '/broadcast', label: 'ব্রডকাস্ট', Icon: Megaphone, permission: 'notices.manage' },
  { href: '/notices', label: "নোটিশ বোর্ড", Icon: Bell, permission: 'notices.manage' },
  { href: '/bookings', label: "বুকিং", Icon: CalendarClock, permission: 'bookings.read' },
  { href: '/kyc', label: "পরিচয় যাচাই", Icon: IdCard, permission: 'kyc.read' },
  { href: '/payouts', label: "উত্তোলন ও ওয়ালেট", Icon: Banknote, permission: 'payouts.read' },
  { href: '/app-payouts', label: "অ্যাপের উত্তোলন", Icon: Wallet, permission: 'payouts.read' },
  { href: '/reports', label: "প্রতিবেদন ও নিষ্পত্তি", Icon: ChartColumn, permission: 'finance.read' },
  { href: '/rewards', label: "পুরস্কার ও রেফারেল", Icon: Gift, permission: 'rewards.read' },
  { href: '/flags', label: "ফিচার সেটিংস", Icon: Flag, permission: 'flags.manage' },
  { href: '/otp', label: "এসএমএস ওটিপি", Icon: MessageSquareLock, permission: 'settings.manage' },
  { href: '/maintenance', label: "রক্ষণাবেক্ষণ", Icon: Wrench, permission: 'settings.manage' },
  { href: '/policies', label: "শর্তাবলি ও নীতিমালা", Icon: FileText, permission: 'settings.manage' },
  { href: '/safety', label: "প্রতিবেদন ও নিরাপত্তা", Icon: ShieldAlert, permission: 'users.read' },
  { href: '/app-chat', label: "অ্যাপ চ্যাট", Icon: MessagesSquare, permission: 'users.read' },
  { href: '/audit', label: "নিরীক্ষা লগ", Icon: ClipboardList, permission: 'audit.read' },
  { href: '/staff', label: "কর্মীদের ভূমিকা", Icon: ShieldCheck, permission: 'users.read' },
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

  if (status !== 'ready') {
    return (
      <main className="grid min-h-screen place-items-center">
        <p role="status" className="text-sm text-ink-soft">অ্যাকাউন্ট যাচাই হচ্ছে…</p>
      </main>
    );
  }

  const items = NAV.filter((item) => !item.permission || can(item.permission));

  const nav = (
    <nav aria-label="অ্যাডমিন" className="grid gap-1">
      {items.map(({ href, label, Icon }) => {
        const active = href === '/' ? pathname === '/' : pathname.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? 'page' : undefined}
            className={cx(
              'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition',
              active ? 'bg-white/15 text-white' : 'text-white/75 hover:bg-white/10 hover:text-white',
            )}
          >
            <Icon size={18} aria-hidden />
            {label}
          </Link>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[16rem_minmax(0,1fr)]">
      <aside
        className={cx(
          'fixed inset-y-0 left-0 z-40 w-64 flex-col bg-gradient-to-b from-brand-ocean to-[#0A3F44] p-4 text-white lg:sticky lg:top-0 lg:flex lg:h-screen',
          menuOpen ? 'flex' : 'hidden',
        )}
      >
        <div className="mb-6 flex items-center justify-between gap-2 px-2">
          <Link href="/" className="flex items-center gap-2">
            <img src="/opurnota-app-192.png" alt="" className="size-8 rounded-lg" />
            <span className="text-base font-bold">অপূর্ণতা অ্যাডমিন</span>
          </Link>
          <button type="button" className="lg:hidden" aria-label="মেনু বন্ধ করুন" onClick={() => setMenuOpen(false)}>
            <X size={20} />
          </button>
        </div>
        {nav}
        <div className="mt-auto rounded-xl bg-white/10 p-3 text-xs text-white/80">
          <p className="font-semibold text-white">{profile?.nickname}</p>
          <p>অ্যাডমিন · বহুধাপ যাচাই চালু</p>
        </div>
      </aside>
      {menuOpen && <div className="fixed inset-0 z-30 bg-brand-ocean/50 lg:hidden" onClick={() => setMenuOpen(false)} />}

      <div className="min-w-0">
        <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-line bg-canvas/85 px-4 py-3 backdrop-blur sm:px-6">
          <button
            type="button"
            className="inline-flex size-10 items-center justify-center rounded-xl border border-line lg:hidden"
            aria-label="মেনু খুলুন"
            onClick={() => setMenuOpen(true)}
          >
            <Menu size={18} />
          </button>
          <Badge tone={adminEnvironment === 'production' ? 'danger' : 'warn'}>
            {adminEnvironment === 'production' ? "প্রোডাকশন" : "পরীক্ষামূলক পরিবেশ"}
          </Badge>
          <div className="ml-auto flex items-center gap-2">
            <ThemeToggle />
            <Button variant="ghost" onClick={() => void signOut()} aria-label="লগআউট">
              <LogOut size={16} aria-hidden />
              <span className="hidden sm:inline">লগআউট</span>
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
        এই পৃষ্ঠা-er অনুমতি ({permission}) আপনার নেই. মালিক-ke বলুন.
      </p>
    );
  }
  return <>{children}</>;
}

