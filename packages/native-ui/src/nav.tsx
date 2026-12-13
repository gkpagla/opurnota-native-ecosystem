import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { BackHandler } from 'react-native';

export type TabKey = 'home' | 'booking' | 'wallet' | 'support' | 'profile';
export type Route =
  | { name: 'tab'; tab: TabKey }
  | { name: 'history' }
  | { name: 'booking-session'; bookingId: string }
  | { name: 'kyc' }
  | { name: 'payout' }
  | { name: 'listener-profile' }
  | { name: 'announcements' }
  | { name: 'about' }
  | { name: 'safety' }
  | { name: 'login' }
  | { name: 'register' };

interface NavValue {
  route: Route;
  push: (route: Route) => void;
  back: () => boolean;
  reset: (route: Route) => void;
  setTab: (tab: TabKey) => void;
}

const NavContext = createContext<NavValue | null>(null);

/** Small stack navigator: enough for this app and no extra native dependency. */
export function NavProvider({ initial, children }: { initial: Route; children: ReactNode }) {
  const [stack, setStack] = useState<Route[]>([initial]);
  const route = stack[stack.length - 1] ?? initial;
  const push = useCallback((next: Route) => setStack((s) => [...s, next]), []);
  const reset = useCallback((next: Route) => setStack([next]), []);
  const setTab = useCallback((tab: TabKey) => setStack([{ name: 'tab', tab }]), []);
  const stackRef = useRef(stack);
  stackRef.current = stack;
  const back = useCallback(() => {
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

  const value = useMemo(() => ({ route, push, back, reset, setTab }), [route, push, back, reset, setTab]);
  return <NavContext.Provider value={value}>{children}</NavContext.Provider>;
}

export function useNav(): NavValue {
  const value = useContext(NavContext);
  if (!value) throw new Error('useNav must be used inside NavProvider');
  return value;
}
