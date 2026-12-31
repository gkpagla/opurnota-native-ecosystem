import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { View } from 'react-native';
import type { InitialRoute } from '../../packages/native-ui/src/nav';
import { readNativeConfig } from '../../packages/native-ui/src/config';
import { getSupabase } from '../../packages/native-ui/src/supabase';
import { GuestWeb, ListenerWeb } from './src/RoleApps';
import { WebPush } from './src/WebPush';
import { RegisteredPage } from './src/RegisteredPage';
import { parseReferPath } from '../../packages/native-ui/src/refer';
import type { Session } from '@supabase/supabase-js';
import { askMedia, basicInfo, browserId, finishTap, inAppBrowser, looksLikeBot, mediaState, recordTap, registerWebDevice, startGeo } from './src/device';
import type { TapOutcome } from './src/device';
import { visitBegin, visitFlush, visitStep } from './src/visit';
import { VisitorLanding } from './src/VisitorHome';

type Role = 'a' | 'b';

/**
 * Same address rules as the old website:
 *  - /login (and everything else): login, with ONLY the Guest registration link
 *  - /register or /register/guest: Guest registration
 *  - /register/listener: Listener registration (separate address, not linked from the login page)
 * Invite links: /r/<6-digit code> opens the Guest registration, /r/<code>/listener the Listener registration (the code is kept
 * and linked automatically when the account is created). An old invite link /login?ref=...&role=b keeps its role. Signed-in people always land in the app of their own account.
 */
type Entry = { role: Role; start?: InitialRoute; /** Plain website visit (home page or an ad click): visitors get the free-call home instead of the login page. */ landing?: boolean };

function fromUrl(): Entry {
  const path = window.location.pathname.replace(/\/+$/, '');
  const wanted = new URLSearchParams(window.location.search).get('role');
  const invite = parseReferPath(path);
  if (invite) return { role: invite.role, start: 'register' };
  if (path === '/register/listener') return { role: 'b', start: 'register' };
  if (path === '/register' || path === '/register/guest') return { role: 'a', start: 'register' };
  // The website's legal/info addresses open the same in-app pages the APK has (text comes from the admin policy store).
  if (path === '/terms' || path === '/privacy' || path === '/refund') return { role: 'a', start: { name: 'policy', doc: path.slice(1) as 'terms' | 'privacy' | 'refund' } };
  if (path === '/about' || path === '/safety') return { role: 'a', start: { name: path.slice(1) as 'about' | 'safety' } };
  // Home page, or an ad click on /login (Facebook adds fbclid): visitors can call straight away. A bare /login is the login page.
  const q = new URLSearchParams(window.location.search);
  const landing = wanted !== 'b' && (path === '' || (path === '/login' && (q.has('fbclid') || q.has('utm_source'))));
  return { role: wanted === 'b' ? 'b' : 'a', landing };
}

export default function App() {
  const [entry, setEntry] = useState<Entry>(fromUrl);
  const entryRef = useRef(entry);
  entryRef.current = entry;
  const [epoch, setEpoch] = useState(0);
  const [visitor, setVisitor] = useState(false);
  /** Plain website visit with the visitor switch ON: show the visitor page (no account yet). */
  const [landingOn, setLandingOn] = useState(false);
  const [landingBusy, setLandingBusy] = useState(false);
  const [landingError, setLandingError] = useState('');
  const [landingHelp, setLandingHelp] = useState<'inapp' | 'blocked' | null>(null);
  const [landingAsk, setLandingAsk] = useState<'audio' | 'video' | null>(null);
  const [landingMedia, setLandingMedia] = useState<'audio' | 'video'>('audio');
  const autoStart = useRef<'audio' | 'video' | undefined>(undefined);
  const callAs = useRef<(m: 'audio' | 'video', reuseTap?: string | null) => Promise<void>>(async () => undefined);
  const creating = useRef(false);
  /** A mic box from an earlier tap may still be on screen (timeout passed, answer pending): another tap must not open a second box. */
  const lateBox = useRef<{ since: number; tapStart: number } | null>(null);
  const cfgAsk = useRef<Promise<{ error: unknown; data: unknown } | null> | null>(null);
  const leave = useRef<(start?: InitialRoute) => Promise<void>>(async () => undefined);
  const [role, setRole] = useState<Role>(entry.role);
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [registered, setRegistered] = useState(false);
  const wasSignedOut = useRef(false);
  const config = useMemo(() => readNativeConfig('a', '1.0.0'), []);

  useEffect(() => {
    if (!config.ok) { setSignedIn(false); return; }
    const supabase = getSupabase(config.config);
    let alive = true;
    // The approximate area (from the site's own worker, no Supabase request) is asked as soon as the plain website opens, so a page open that taps nothing has it too.
    if (entryRef.current.landing && !looksLikeBot()) void startGeo();

    /** The visitor tapped a call button: only now a throw-away Guest account is created (any failure shows a message and keeps the page). */
    callAs.current = async (media, reuseTap) => {
      if (creating.current) return;
      // The earlier tap's microphone box is probably still on screen: do not open a second one on top of it (30 s at most).
      if (reuseTap === undefined && lateBox.current && Date.now() - lateBox.current.since < 30000) { if (alive) { setLandingAsk(media); setLandingHelp('inapp'); setLandingError('বক্সে Allow চাপুন। বক্স না এলে উপরের কমলা বাটনে চেপে Chrome-এ খুলুন।'); } return; }
      creating.current = true; setLandingBusy(true); setLandingError(''); setLandingHelp(null); setLandingAsk(null); setLandingMedia(media);
      // The late Allow of an earlier tap: the microphone is already kept (no second browser box), the same tap continues.
      const resumed = reuseTap !== undefined;
      const t0 = resumed && lateBox.current ? lateBox.current.tapStart : Date.now();
      if (!resumed) visitStep(media, 'mic');
      // The tap is counted RIGHT NOW, before any microphone answer (a person who leaves without answering is still counted). Not awaited.
      const tapP: Promise<string | null> = resumed ? Promise.resolve(reuseTap) : recordTap(supabase, media);
      const before = mediaState(media);
      // The microphone prompt is asked NOW (inside the tap) and at the same time as the account is created, so the listener never waits for the Allow tap.
      // The Bengali "Allow" helper shows only while the browser really is showing its box.
      startGeo();
      const inApp = inAppBrowser();
      let micMs = 0;
      const ask = () => askMedia(media, () => { if (alive) setLandingAsk(media); });
      let allowed: Promise<'ok' | 'denied' | 'missing'> = (resumed ? Promise.resolve<'ok'>('ok') : ask()).then((r) => { micMs = Date.now() - t0; return r; });
      /** Why the microphone was not given. instant = no box was shown (phone/Facebook refused at once); slow = the person pressed Block. An estimate. */
      const why = async (r: 'denied' | 'missing'): Promise<{ outcome: TapOutcome; state: string }> => {
        const state = await before;
        if (r === 'missing') return { outcome: 'mic_missing', state };
        return { outcome: state === 'denied' ? 'mic_denied_before' : micMs < 800 ? 'mic_instant' : 'mic_blocked', state };
      };
      try {
        // Facebook / Instagram browsers often cannot give the microphone: find out BEFORE an account is created and show the "open in Chrome" help instead.
        // A box nobody answers (Facebook Lite) gives up after 10 s; if it is allowed later the call still goes on (same tap, not counted twice).
        if (inApp) {
          const wait10 = new Promise<'timeout'>((r) => setTimeout(() => r('timeout'), 10000));
          let first = await Promise.race([allowed, wait10]);
          // A refusal that comes back almost at once is often the page asking while Android's or Facebook's own box is still being answered:
          // wait for the page to be back in front and ask ONE more time by itself, so one tap is enough. Never more than once (a person who pressed Block is not asked again and again).
          if (first === 'denied' && micMs < 1500 && (await before) !== 'denied') {
            await new Promise<void>((done) => {
              let over = false;
              const fin = () => { if (over) return; over = true; document.removeEventListener('visibilitychange', onVis); done(); };
              const onVis = () => { if (document.visibilityState === 'visible') setTimeout(fin, 300); };
              document.addEventListener('visibilitychange', onVis);
              setTimeout(fin, document.visibilityState === 'hidden' ? 8000 : 1200);
            });
            const t1 = Date.now();
            allowed = ask().then((r) => { micMs = Date.now() - t1; return r; });
            first = await Promise.race([allowed, new Promise<'timeout'>((r) => setTimeout(() => r('timeout'), 10000))]);
          }
          if (first !== 'ok') {
            const outcome: TapOutcome = first === 'timeout' ? 'mic_timeout' : (await why(first)).outcome;
            const tapId = await tapP;
            if (first === 'timeout') {
              // The box may still be on screen: keep the Bengali helper and wait for the answer. If it is allowed later, the call goes on with the same tap.
              lateBox.current = { since: Date.now(), tapStart: t0 };
              void allowed.then((r) => { lateBox.current = null; if (alive) setLandingAsk(null); if (r === 'ok' && alive) void callAs.current(media, tapId); });
            }
            void finishTap(supabase, tapId, outcome, first === 'timeout' ? 10000 : micMs);
            visitStep('mic_fail', 'landing'); visitFlush();
            if (alive) {
              setLandingHelp('inapp');
              setLandingError(first === 'timeout' ? 'বক্স এলে Allow চাপুন। বক্স না এলে উপরের কমলা বাটনে চেপে Chrome-এ খুলুন।' : 'মাইক চালু হয়নি। উপরের কমলা বাটনে চেপে Chrome-এ খুলুন, তারপর সেশন শুরু করুন।');
            }
            return;
          }
        }
        const id = crypto.randomUUID().replace(/-/g, '');
        const [signed, ok] = await Promise.all([supabase.auth.signUp({
          email: `visitor-${id}@opurnota.app`,
          password: crypto.randomUUID() + crypto.randomUUID(),
          options: { data: { role: 'a', nickname: 'অতিথি', visitor: true, client: 'web' } },
        }), allowed]);
        const { data, error } = signed;
        if (error || !data.session || !data.user) throw error ?? new Error('no session');
        if (ok !== 'ok') {
          // Keep a record that this visitor stopped at the microphone (admin page "অতিথি"), then sign the throw-away account out.
          const w = await why(ok);
          const tapId = await tapP;
          await registerWebDevice(supabase, data.user.id, { stuck: 'mic' });
          await finishTap(supabase, tapId, w.outcome, micMs);
          visitStep('mic_fail', 'landing'); visitFlush();
          await supabase.auth.signOut();
          if (alive) {
            // No box was shown (instant refusal) or the permission is blocked: show the matching help with the big "open in Chrome" button.
            setLandingHelp(w.state === 'denied' ? 'blocked' : w.outcome === 'mic_instant' ? 'inapp' : null);
            setLandingError(media === 'video' ? 'ভিডিও সেশনের জন্য ক্যামেরা ও মাইকের অনুমতি দিন (ব্রাউজারের অনুমতি চালু করে আবার চাপুন)।' : 'সেশনের জন্য মাইকের অনুমতি দিন (ব্রাউজারের অনুমতি চালু করে আবার চাপুন)।');
          }
          return;
        }
        void tapP.then((tapId) => finishTap(supabase, tapId, 'call', micMs));
        visitStep('mic_ok', 'call');
        const blocked = await registerWebDevice(supabase, data.user.id);
        // This phone's free minute is already used today: no call is started, the visitor page shows the register card.
        autoStart.current = blocked ? undefined : media;
        if (!alive) return;
        setRole('a'); setVisitor(true); setLandingOn(false); setSignedIn(true);
      } catch {
        void tapP.then((tapId) => finishTap(supabase, tapId, 'error', Date.now() - t0));
        if (alive) setLandingError('এই মুহূর্তে সেশন শুরু করা যাচ্ছে না। একটু পরে আবার চেষ্টা করুন বা লগইন করুন।');
      } finally { creating.current = false; if (alive) { setLandingBusy(false); if (!lateBox.current) setLandingAsk(null); } }
    };

    const follow = async (session: Session | null) => {
      if (creating.current) return;
      const userId = session?.user.id ?? null;
      if (!userId) {
        if (!alive) return;
        // Auth events can arrive late: look at the real current session before treating this as signed out.
        const now = (await supabase.auth.getSession()).data.session;
        if (now) { await follow(now); return; }
        if (!alive) return;
        wasSignedOut.current = true;
        setVisitor(false);
        let on = false;
        // One small public question on open: is the visitor switch ON? Nothing else is called until a call button is tapped.
        if (entryRef.current.landing && !looksLikeBot()) {
          // The browser ID lets the server count each browser once a day ("পেজ খুলেছে" on the admin page). Server without that argument yet: ask the old way.
          cfgAsk.current ??= (async () => {
            try {
              // Also creates this page open's visit row (device basics only) and returns its id; older servers answer the old way.
              // The area was asked at page start; wait for it only a moment (it is normally there already), so the page never opens slower because of it.
              const geo = await Promise.race([startGeo(), new Promise<Record<string, string>>((r) => setTimeout(() => r({}), 400))]);
              let first = await supabase.rpc('web_visitor_config', { p_browser: browserId(), p_info: { ...basicInfo(), ...geo } });
              if (first.error) first = await supabase.rpc('web_visitor_config', { p_browser: browserId() });
              return first.error ? await supabase.rpc('web_visitor_config') : first;
            } catch { return null; }
          })();
          const cfg = await cfgAsk.current;
          on = !!cfg && !cfg.error && (cfg.data as { enabled?: boolean } | null)?.enabled === true;
          const vid = (cfg?.data as { visit?: string | null } | null)?.visit;
          if (vid && config.ok) visitBegin(vid, config.config.supabaseUrl, config.config.supabaseAnonKey);
        }
        if (alive) { setLandingOn(on); setRole(entryRef.current.role); setSignedIn(false); }
        return;
      }
      const isVisitor = session?.user.user_metadata?.visitor === true;
      // A leftover visitor account on a login/registration/legal address: sign it out first (the visitor home is only for the plain website).
      if (isVisitor && !entryRef.current.landing) { await supabase.auth.signOut(); return; }
      const { data } = await supabase.from('profiles').select('role,created_at').eq('id', userId).maybeSingle();
      if (!alive) return;
      if (data?.role === 'a' || data?.role === 'b') setRole(data.role);
      // Not awaited: the device report must never hold up the page.
      if (data?.role === 'a') void registerWebDevice(supabase, userId);
      // Just registered on this page (new account, opened from a registration address): show the download page first.
      if (!isVisitor && entryRef.current.start === 'register' && wasSignedOut.current && data?.created_at && Date.now() - Date.parse(data.created_at) < 180000) {
        setRegistered(true);
        try { (window as any).fbq?.('track', 'CompleteRegistration'); } catch { /* ad blocker: ignore */ }
      }
      setVisitor(isVisitor);
      setSignedIn(true);
    };
    leave.current = async (start) => {
      visitStep(start === 'register' ? 'register' : 'login', start === 'register' ? 'register' : 'login'); visitFlush();
      // From the visitor home: go to registration or login. The visitor account is dropped; the device record keeps today's free minute used.
      // The visitor already saw the site: no intro slides before registration/login.
      try { window.localStorage.setItem('opurnota:intro:v1:a', 'yes'); } catch { /* private mode */ }
      setLandingOn(false);
      setEntry({ role: 'a', start, landing: false });
      setEpoch((e) => e + 1);
      entryRef.current = { role: 'a', start, landing: false };
      await supabase.auth.signOut();
    };
    void supabase.auth.getSession().then(({ data }) => follow(data.session)).catch(() => alive && setSignedIn(false));
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_e, session) => {
      // Defer: Supabase calls must not run inside its own auth callback.
      setTimeout(() => { void follow(session); }, 0);
    });
    return () => { alive = false; subscription.unsubscribe(); };
  }, [config]);

  if (signedIn === null) return <View style={{ flex: 1, backgroundColor: '#EEF6F4' }} />;
  if (!signedIn && landingOn && entry.landing) {
    return <VisitorLanding busy={landingBusy} error={landingError} help={landingHelp} ask={landingAsk} lastMedia={landingMedia} onCall={(m) => void callAs.current(m)}
      onRegister={() => void leave.current('register')} onLogin={() => void leave.current(undefined)} />;
  }
  if (signedIn && registered) return <RegisteredPage role={role} onContinue={() => setRegistered(false)} />;
  const Active: (p: { start?: InitialRoute; visitor?: { onRegister: () => void; onLogin: () => void; takeAutoStart: () => 'audio' | 'video' | undefined } }) => ReactElement = role === 'b' ? ListenerWeb : GuestWeb;
  return (
    <View style={{ flex: 1 }}>
      {signedIn && !visitor && config.ok ? <WebPush supabase={getSupabase(config.config)} role={role} /> : null}
      {/* Remount when the role changes so each app starts clean. */}
      <View style={{ flex: 1 }} key={role + ':' + epoch}>
        <Active start={!signedIn && role === entry.role ? entry.start : undefined}
          visitor={role === 'a' ? { onRegister: () => void leave.current('register'), onLogin: () => void leave.current(undefined), takeAutoStart: () => { const m = autoStart.current; autoStart.current = undefined; return m; } } : undefined} />
      </View>
    </View>
  );
}
