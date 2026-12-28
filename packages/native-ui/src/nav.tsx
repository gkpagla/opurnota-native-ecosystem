import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { BackHandler } from 'react-native';

/** Web only: where the signed-out flow starts (registration, or a legal/info page opened by its address). */
export type InitialRoute = 'register' | { name: 'policy'; doc: 'terms' | 'privacy' | 'refund' } | { name: 'about' | 'safety' };
export const initialRouteOf = (r?: InitialRoute) => (r === undefined ? { name: 'login' as const } : typeof r === 'string' ? { name: r } : r);
export type TabKey = 'home' | 'booking' | 'wallet' | 'support' | 'profile';
export type Route =
  | { name: 'tab'; tab: TabKey }
  | { name: 'history' }
  | { name: 'money-history'; card: 'balance' | 'earned' | 'sms' | 'pending' | 'paid' }
  | { name: 'booking-session'; bookingId: string }
  | { name: 'kyc' }
  | { name: 'payout' }
  | { name: 'listener-profile' }
  | { name: 'announcements' }
  | { name: 'help' }
  | { name: 'about' }
  | { name: 'safety' }
  | { name: 'policy'; doc: 'terms' | 'privacy' | 'refund' }
  | { name: 'safety-center' }
  | { name: 'rewards' }
  | { name: 'referral-tree' }
  | { name: 'report-user'; userId: string; nickname: string }
  | { name: 'messages'; tab?: 'chats' | 'requests' }
  | { name: 'chat-thread'; conversationId: string; otherId: string; nickname: string }
  | { name: 'login' }
  | { name: 'login-options' }
  | { name: 'register' };

interface NavValue {
  route: Route;
  push: (route: Route) => void;
  back: () => boolean;
  reset: (route: Route) => void;
  setTab: (tab: TabKey) => void;
  /** Side menu (signed-in apps only). `hasDrawer` is false on the login screens. */
  hasDrawer: boolean;
  drawerOpen: boolean;
  openDrawer: () => void;
  closeDrawer: () => void;
}

const NavContext = createContext<NavValue | null>(null);

/** Small stack navigator: enough for this app and no extra native dependency. */
export function NavProvider({ initial, drawer = false, children }: { initial: Route; drawer?: boolean; children: ReactNode }) {
  const [stack, setStack] = useState<Route[]>([initial]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawerRef = useRef(drawerOpen);
  drawerRef.current = drawerOpen;
  const openDrawer = useCallback(() => setDrawerOpen(true), []);
  const closeDrawer = useCallback(() => setDrawerOpen(false), []);
  const route = stack[stack.length - 1] ?? initial;
  const push = useCallback((next: Route) => { setDrawerOpen(false); setStack((s) => [...s, next]); }, []);
  const reset = useCallback((next: Route) => { setDrawerOpen(false); setStack([next]); }, []);
  const setTab = useCallback((tab: TabKey) => { setDrawerOpen(false); setStack([{ name: 'tab', tab }]); }, []);
  const stackRef = useRef(stack);
  stackRef.current = stack;
  const back = useCallback(() => {
    if (drawerRef.current) { setDrawerOpen(false); return true; }
    const s = stackRef.current;
    if (s.length > 1) { setStack(s.slice(0, -1)); return true; }
    const top = s[0];
    if (top?.name === 'tab' && top.tab !== 'home') { setStack([{ name: 'tab', tab: 'home' }]); return true; }
    return false;
  }, []);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => back());
    return () => sub.remove();
  }, [back]);

  const value = useMemo(() => ({ route, push, back, reset, setTab, hasDrawer: drawer, drawerOpen, openDrawer, closeDrawer }),
    [route, push, back, reset, setTab, drawer, drawerOpen, openDrawer, closeDrawer]);
  return <NavContext.Provider value={value}>{children}</NavContext.Provider>;
}

/** Same as useNav, but returns null outside a NavProvider (for shared UI such as Screen). */
export function useOptionalNav(): NavValue | null {
  return useContext(NavContext);
}

export function useNav(): NavValue {
  const value = useContext(NavContext);
  if (!value) throw new Error('useNav must be used inside NavProvider');
  return value;
}


