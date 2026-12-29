import { useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import type { InitialRoute } from '../../packages/native-ui/src/nav';
import { readNativeConfig } from '../../packages/native-ui/src/config';
import { getSupabase } from '../../packages/native-ui/src/supabase';
import { GuestWeb, ListenerWeb } from './src/RoleApps';
import { WebPush } from './src/WebPush';
import { RegisteredPage } from './src/RegisteredPage';
import { parseReferPath } from '../../packages/native-ui/src/refer';

type Role = 'a' | 'b';

/**
 * Same address rules as the old website:
 *  - /login (and everything else): login, with ONLY the Guest registration link
 *  - /register or /register/guest: Guest registration
 *  - /register/listener: Listener registration (separate address, not linked from the login page)
 * Invite links: /r/<6-digit code> opens the Guest registration, /r/<code>/listener the Listener registration (the code is kept
 * and linked automatically when the account is created). An old invite link /login?ref=...&role=b keeps its role. Signed-in people always land in the app of their own account.
 */
function fromUrl(): { role: Role; start?: InitialRoute } {
  const path = window.location.pathname.replace(/\/+$/, '');
  const wanted = new URLSearchParams(window.location.search).get('role');
  const invite = parseReferPath(path);
  if (invite) return { role: invite.role, start: 'register' };
  if (path === '/register/listener') return { role: 'b', start: 'register' };
  if (path === '/register' || path === '/register/guest') return { role: 'a', start: 'register' };
  // The website's legal/info addresses open the same in-app pages the APK has (text comes from the admin policy store).
  if (path === '/terms' || path === '/privacy' || path === '/refund') return { role: 'a', start: { name: 'policy', doc: path.slice(1) as 'terms' | 'privacy' | 'refund' } };
  if (path === '/about' || path === '/safety') return { role: 'a', start: { name: path.slice(1) as 'about' | 'safety' } };
  // Facebook ad visitors (Facebook adds fbclid to ad clicks) go straight to the Guest registration form; the sign-in link is on that form.
  const q = new URLSearchParams(window.location.search);
  if (q.has('fbclid') && wanted !== 'b' && (path === '' || path === '/login')) return { role: 'a', start: 'register' };
  return { role: wanted === 'b' ? 'b' : 'a' };
}

/** Registration addresses never wait behind the intro slides (the same marker the slides' "skip" sets). */
function skipIntroForRegistration(start: InitialRoute | undefined, role: Role) {
  if (start !== 'register') return;
  try { window.localStorage.setItem('opurnota:intro:v1:' + role, 'yes'); } catch { /* private mode: slides show as before */ }
}

export default function App() {
  const entry = useMemo(() => { const e = fromUrl(); skipIntroForRegistration(e.start, e.role); return e; }, []);
  const [role, setRole] = useState<Role>(entry.role);
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [registered, setRegistered] = useState(false);
  const wasSignedOut = useRef(false);
  const config = useMemo(() => readNativeConfig('a', '1.0.0'), []);

  useEffect(() => {
    if (!config.ok) { setSignedIn(false); return; }
    const supabase = getSupabase(config.config);
    let alive = true;
    const follow = async (userId: string | null) => {
      if (!userId) { if (alive) { wasSignedOut.current = true; setRole(entry.role); setSignedIn(false); } return; }
      const { data } = await supabase.from('profiles').select('role,created_at').eq('id', userId).maybeSingle();
      if (!alive) return;
      if (data?.role === 'a' || data?.role === 'b') setRole(data.role);
      // Just registered on this page (new account, opened from a registration address): show the download page first.
      if (entry.start === 'register' && wasSignedOut.current && data?.created_at && Date.now() - Date.parse(data.created_at) < 180000) {
        setRegistered(true);
        try { (window as any).fbq?.('track', 'CompleteRegistration'); } catch { /* ad blocker: ignore */ }
      }
      setSignedIn(true);
    };
    void supabase.auth.getSession().then(({ data }) => follow(data.session?.user.id ?? null)).catch(() => alive && setSignedIn(false));
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_e, session) => {
      // Defer: Supabase calls must not run inside its own auth callback.
      setTimeout(() => { void follow(session?.user.id ?? null); }, 0);
    });
    return () => { alive = false; subscription.unsubscribe(); };
  }, [config, entry.role]);

  if (signedIn === null) return <View style={{ flex: 1, backgroundColor: '#EEF6F4' }} />;
  if (signedIn && registered) return <RegisteredPage role={role} onContinue={() => setRegistered(false)} />;
  const Active = role === 'b' ? ListenerWeb : GuestWeb;
  return (
    <View style={{ flex: 1 }}>
      {signedIn && config.ok ? <WebPush supabase={getSupabase(config.config)} role={role} /> : null}
      {/* Remount when the role changes so each app starts clean. */}
      <View style={{ flex: 1 }} key={role}><Active start={!signedIn && role === entry.role ? entry.start : undefined} /></View>
    </View>
  );
}
