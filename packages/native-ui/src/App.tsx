import { OnboardingGate } from './screens/OnboardingGate';
import { ReferAutoClaim, ReferScreen } from './screens/ReferScreen';
import { ReferralLinkProvider } from './referral-links';
import { RewardsScreen } from './screens/RewardsScreen';
import { HelpScreen } from './screens/HelpScreen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState, Appearance, Linking, Platform, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppProvider, useApp } from './auth';
import { readNativeConfig, type AppRole } from './config';
import { NavProvider, initialRouteOf, useNav, type InitialRoute, type TabKey } from './nav';
import { BiometricGate } from './security';
import { getSupabase } from './supabase';
import { colors, currentScheme } from './theme';
import { Banner, Button, Card, H2, Loading, P, Screen } from './ui';
import { LoginScreen, RegisterScreen } from './screens/AuthScreens';
import { LoginOptionsScreen } from './screens/LoginOptionsScreen';
import { AboutScreen, SafetyScreen } from './screens/InfoScreens';
import { PolicyScreen, policyLabels } from './screens/PolicyScreen';
import { ReportUserScreen, SafetyCenterScreen } from './safety/SafetyScreens';
import { ProfileScreen } from './screens/ProfileScreen';
import { AnnouncementsScreen } from './screens/Announcements';
import { HistoryScreen } from './screens/HistoryScreen';
import { BookingSessionScreen } from './booking/BookingSessionScreen';
import { GuestFreeOfferProvider, ListenerAppPopup } from './guest-free-offer';
import { CallProvider } from './call/CallProvider';
import { ScreenShareSupport } from './support/ScreenShare';
import { LoginPermissions } from './call/LoginPermissions';
import { NotificationRouting } from './call/NotificationRouting';
import { useBroadcastRegistration } from './call/push';
import { CallOverlay } from './call/CallScreens';
import { AppUpdateGate, useSupportUnread } from './app-update';
import { ListenerPresenceKeeper } from './screens/ListenerHomeScreen';
import { V3Provider, useV3 } from './v3';
import { LiveBookingAdapter } from './booking/live-adapter';
import { MockBookingAdapter, setBookingAdapter } from './booking/adapter';
import { StagingPayoutAdapter } from './payout/live-adapter';
import { MockPayoutAdapter, setPayoutAdapter } from './payout/adapter';
import { KycScreen, ListenerProfileEditor, PayoutScreen } from './payout/PayoutScreens';
import { ConsentGate } from './v3-screens';
import { SideDrawer, type DrawerItem, type DrawerSection } from './shell/Drawer';
import { ChatThreadScreen, MessagesScreen, useChatOn } from './chat/ChatScreens';

export interface OpurnotaAppProps {
  role: AppRole;
  appVersion: string;
  logo?: number;
  /** Web only: open the signed-out flow on registration (the website has /register/guest and /register/listener). */
  initialRoute?: InitialRoute;
  /** Web only: home page for website visitors (a throw-away Guest account marked user_metadata.visitor). Native apps never pass this. */
  visitor?: { home: () => ReactNode };
  /** Role-specific signed-in tab screens. Missing tabs are hidden. */
  tabs?: Partial<Record<TabKey, () => ReactNode>>;
}

const tabLabels: Record<TabKey, string> = { home: 'হোম', booking: 'বুকিং', wallet: 'ওয়ালেট', support: 'হেল্পলাইন', profile: 'প্রোফাইল' };

/** Root component shared by the Guest and Listener apps. */
export function OpurnotaApp(props: OpurnotaAppProps) {
  const [scheme, setScheme] = useState(currentScheme());
  useEffect(() => {
    const sub = Appearance.addChangeListener(() => setScheme(currentScheme()));
    return () => sub.remove();
  }, []);
  const config = useMemo(() => readNativeConfig(props.role, props.appVersion), [props.role, props.appVersion]);

  return (
    // Remount on light/dark change so every screen reads the new palette.
    <SafeAreaProvider key={scheme}>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <AppUpdateGate role={props.role}>
        {config.ok ? (
          <AppProvider role={props.role} config={config.config} supabase={getSupabase(config.config)}>
            <ReferralLinkProvider role={props.role}><Root {...props} /></ReferralLinkProvider>
          </AppProvider>
        ) : (
          <Screen title="অপূর্ণতা"><Banner text={config.reason} /></Screen>
        )}
      </AppUpdateGate>
    </SafeAreaProvider>
  );
}

function Root(props: OpurnotaAppProps) {
  const { session, profile, loading, role, signOut } = useApp();
  useBroadcastRegistration();
  if (loading) return <Loading />;
  if (!session) {
    return <NavProvider initial={initialRouteOf(props.initialRoute)}><OnboardingGate role={role} logo={props.logo} startRoute={props.initialRoute}><SignedOut logo={props.logo} /></OnboardingGate></NavProvider>;
  }
  if (!profile) return <ProfileMissing onSignOut={() => void signOut()} />;
  if (profile.role !== role) return <WrongApp onSignOut={() => void signOut()} />;
  if (props.visitor && session.user.user_metadata?.visitor === true) {
    // Website visitor: only the visitor home, the call screens and the legal pages. No menu, wallet or chat.
    return (
      <NavProvider initial={{ name: 'tab', tab: 'home' }}>
        <V3Provider>
          <CallProvider>
            <VisitorPage home={props.visitor.home} />
            <CallOverlay role={props.role} />
          </CallProvider>
        </V3Provider>
      </NavProvider>
    );
  }
  return (
    <BiometricGate onSignOut={() => void signOut()}>
      <NavProvider initial={{ name: 'tab', tab: 'home' }} drawer>
        <V3Provider>
          <ConsentGate>
            <CallProvider>
              <LoginPermissions />
              <NotificationRouting />
              <ScreenShareSupport />
              <StagingBackends>
                <SignedIn tabs={props.tabs} logo={props.logo} appVersion={props.appVersion} />
              </StagingBackends>
              <CallOverlay role={props.role} />
            </CallProvider>
          </ConsentGate>
        </V3Provider>
      </NavProvider>
    </BiometricGate>
  );
}

function VisitorPage({ home }: { home: () => ReactNode }) {
  const { route } = useNav();
  if (route.name === 'policy') return <PolicyScreen doc={route.doc} />;
  return <View style={{ flex: 1 }}>{home()}</View>;
}

/**
 * Sandbox/staging builds: when the server turns calls.scheduled_bookings on, booking uses the real
 * booking backend and KYC goes to the server. Otherwise (and always in production) the demo adapters stay.
 * Children remount when the backend changes so no screen keeps the old adapter's data.
 */
function StagingBackends({ children }: { children: ReactNode }) {
  const { supabase } = useApp();
  const v3 = useV3();
  const live = v3.flag('calls.scheduled_bookings');
  useMemo(() => {
    setBookingAdapter(live ? new LiveBookingAdapter(supabase) : new MockBookingAdapter());
    setPayoutAdapter(live ? new StagingPayoutAdapter(supabase) : new MockPayoutAdapter());
  }, [live, supabase]);
  return <View key={live ? 'live' : 'demo'} style={{ flex: 1 }}>{children}</View>;
}

function SignedOut({ logo }: { logo?: number }) {
  const { route } = useNav();
  if (route.name === 'register') return <RegisterScreen />;
  if (route.name === 'about') return <AboutScreen />;
  if (route.name === 'safety') return <SafetyScreen />;
  if (route.name === 'policy') return <PolicyScreen doc={route.doc} />;
  return <LoginScreen logo={logo} />;
}

type SignedInRoute = ReturnType<typeof useNav>['route'];

/**
 * Signed-in shell: the page, plus the left side menu that holds every section (like the admin panel).
 * Routing and the sandbox-only gates are unchanged from the earlier bottom-tab version.
 */
function SignedIn({ tabs, logo, appVersion }: { tabs?: OpurnotaAppProps['tabs']; logo?: number; appVersion: string }) {
  const nav = useNav();
  const { route } = nav;
  const { role, profile, signOut, supabase } = useApp();
  const userId = profile?.id;
  useEffect(() => {
    if (!userId) return;
    const isWeb = Platform.OS === 'web';
    const ping = () => {
      if (isWeb ? typeof document !== 'undefined' && document.hidden : AppState.currentState === 'background' || AppState.currentState === 'inactive') return;
      void (async () => {
        try {
          await supabase.rpc('record_client_usage', {
            p_platform: isWeb ? 'web' : Platform.OS,
            p_app_version: isWeb ? null : appVersion,
          });
        } catch {
          // Activity tracking must never interrupt app usage.
        }
      })();
    };
    ping();
    const timer = setInterval(ping, 5 * 60 * 1000);
    const subscription = isWeb ? null : AppState.addEventListener('change', state => {
      if (state === 'active') ping();
    });
    if (isWeb && typeof document !== 'undefined') document.addEventListener('visibilitychange', ping);
    return () => {
      clearInterval(timer);
      subscription?.remove();
      if (isWeb && typeof document !== 'undefined') document.removeEventListener('visibilitychange', ping);
    };
  }, [userId, appVersion, supabase]);
  // Booking runs on demo data until staging is approved, so it never shows in a production build.
  const bookingOn = true;
  const tab = route.name === 'tab' && (route.tab !== 'booking' || bookingOn) ? route.tab : 'home';
  const chatOn = useChatOn();
  const v3 = useV3();
  const supportUnread = useSupportUnread();
  const rewardsOn = role === 'b' && v3.flag('opportunity.centre_enabled');
  const available = (Object.keys(tabLabels) as TabKey[]).filter((k) => (k === 'profile' || k === 'home' || tabs?.[k]) && (k !== 'booking' || bookingOn));

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={{ flex: 1 }}>
        {role === 'a' ? <GuestFreeOfferProvider key={profile?.id}><Page route={route} tab={tab} tabs={tabs} bookingOn={bookingOn} /></GuestFreeOfferProvider>
          : <Page route={route} tab={tab} tabs={tabs} bookingOn={bookingOn} />}
      </View>
      <ReferAutoClaim />
      {role === 'b' ? <><ListenerPresenceKeeper /><ListenerAppPopup /></> : null}
      <SideDrawer
        logo={logo}
        name={profile?.nickname || 'বন্ধু'}
        roleLabel={role === 'a' ? 'অতিথি অ্যাপ' : 'শ্রোতা অ্যাপ'}
        envLabel={bookingOn ? 'পরীক্ষামূলক সংস্করণ (স্যান্ডবক্স)' : undefined}
        footer={`Opurnota © 2026 · v${appVersion}`}
        onSignOut={() => void signOut()}
        sections={menuSections({ role, route, tab, available, bookingOn, chatOn, rewardsOn, supportUnread, nav })}
      />
    </View>
  );
}

function Page({ route, tab, tabs, bookingOn }: { route: SignedInRoute; tab: TabKey; tabs?: OpurnotaAppProps['tabs']; bookingOn: boolean }) {
  const chatOn = useChatOn();
  if (route.name === 'about') return <AboutScreen />;
  if (route.name === 'safety') return <SafetyScreen />;
  if (route.name === 'policy') return <PolicyScreen doc={route.doc} />;
  if (route.name === 'announcements') return <AnnouncementsScreen />;
  if (route.name === 'help') return <HelpScreen />;
  if (route.name === 'referral-tree') return <ReferScreen />;
  if (route.name === 'rewards') return <RewardsScreen />;
  if (route.name === 'history') return <HistoryScreen />;
  if (route.name === 'login-options') return <LoginOptionsScreen />;
  if (route.name === 'booking-session' && bookingOn) return <BookingSessionScreen bookingId={route.bookingId} />;
  // Step 8 screens run on demo data until staging is ready, so they are sandbox-only too.
  if (route.name === 'kyc' && bookingOn) return <KycScreen />;
  if (route.name === 'payout' && bookingOn) return <PayoutScreen />;
  if (route.name === 'listener-profile' && bookingOn) return <ListenerProfileEditor />;
  // Safety backend (rating/report/block) exists only on sandbox/staging so far.
  if (route.name === 'safety-center') return <SafetyCenterScreen />;
  if (route.name === 'report-user' && bookingOn) return <ReportUserScreen userId={route.userId} nickname={route.nickname} />;
  // Paid chat: sandbox/staging only and only when the server flag chat.paid_messages is on.
  if (route.name === 'messages' && chatOn) return <MessagesScreen />;
  if (route.name === 'chat-thread' && chatOn) return <ChatThreadScreen conversationId={route.conversationId} otherId={route.otherId} nickname={route.nickname} />;
  return tab === 'profile' ? <ProfileScreen /> : <>{tabs?.[tab]?.() ?? <HomePlaceholder />}</>;
}

const tabGlyph: Record<TabKey, string> = { home: '⌂', booking: '◷', wallet: '৳', support: '✉', profile: '◉' };

function menuSections({ role, route, tab, available, bookingOn, chatOn, rewardsOn, supportUnread, nav }: {
  supportUnread: number; rewardsOn: boolean; role: AppRole; route: SignedInRoute; tab: TabKey; available: TabKey[]; bookingOn: boolean; chatOn: boolean; nav: ReturnType<typeof useNav>;
}): DrawerSection[] {
  const onTab = route.name === 'tab';
  const tabItem = (key: TabKey, label = tabLabels[key]): DrawerItem => ({
    key, label, glyph: tabGlyph[key], active: onTab && tab === key, onPress: () => nav.setTab(key),
    badge: key === 'booking' ? 'পরীক্ষামূলক' : undefined,
  });
  const page = (name: 'history' | 'announcements' | 'safety' | 'about' | 'kyc' | 'payout' | 'listener-profile' | 'safety-center' | 'rewards' | 'referral-tree', label: string, glyph: string, badge?: string): DrawerItem => ({
    key: name, label, glyph, badge, active: route.name === name,
    // Home stays underneath, so Android back returns to Home instead of closing the app.
    onPress: () => { nav.setTab('home'); nav.push({ name } as SignedInRoute); },
  });
  const has = (k: TabKey) => available.includes(k);
  const main: DrawerItem[] = [];
  // Website only (not iPhone/iPad, an APK can't be installed there): first menu item sends to the matching Android app.
  if (Platform.OS === 'web' && typeof navigator !== 'undefined' && !/iPhone|iPad|iPod/i.test(navigator.userAgent)) {
    main.push({ key: 'app-download', label: 'অ্যাপ ডাউনলোড করুন', glyph: '↓', active: false,
      onPress: () => { void Linking.openURL(role === 'a' ? 'https://opurnota.app/get/guest' : 'https://opurnota.app/get/listener'); } });
  }
  main.push(tabItem('home'));
  if (has('booking')) main.push(tabItem('booking', role === 'a' ? 'সেশন বুকিং' : 'বুকিং স্লট'));
  if (has('wallet')) main.push(tabItem('wallet', role === 'a' ? 'ওয়ালেট ও টাকা যোগ' : 'ওয়ালেট ও আয়'));
  if (chatOn) {
    main.push({ key: 'messages', label: "বার্তা", glyph: '✉', badge: 'পরীক্ষামূলক', active: route.name === 'messages' || route.name === 'chat-thread',
      onPress: () => { nav.setTab('home'); nav.push({ name: 'messages' }); } });
  }
  main.push(page('referral-tree', 'রেফার করে আয়', '♧'));
  if (rewardsOn) main.push(page('rewards', 'রিওয়ার্ড ও টাস্ক', '★'));
  main.push(page('history', 'সেশন ও ওয়ালেটের ইতিহাস', '↻'));
  main.push(page('announcements', 'নোটিশ বোর্ড', '✦'));

  const sections: DrawerSection[] = [{ items: main }];
  if (role === 'b' && bookingOn) {
    sections.push({ title: 'শ্রোতা প্রোফাইল ও পেমেন্ট', items: [
      page('listener-profile', 'আমার পরিচিতি', '✎', 'পরীক্ষামূলক'),
      page('kyc', 'পরিচয় যাচাই (KYC)', '✓', 'পরীক্ষামূলক'),
      page('payout', 'আয় উত্তোলন', '↗', 'পরীক্ষামূলক'),
    ] });
  }
  const account: DrawerItem[] = [tabItem('profile', 'প্রোফাইল ও সেটিংস')];
  account.push({ key: 'help', label: 'সহায়তা ও সাধারণ প্রশ্ন', glyph: '?', active: route.name === 'help',
    onPress: () => { nav.setTab('home'); nav.push({ name: 'help' }); } });
  if (has('support')) { const it = tabItem('support', 'হেল্পলাইন'); if (supportUnread) it.badge = '● ' + supportUnread + ' নতুন'; account.push(it); }
  account.push(page('safety-center', 'রেটিং ও ব্লক তালিকা', '★'));
  account.push(page('safety', 'নিরাপত্তা নির্দেশনা', '⛨'));
  account.push(page('about', 'আমাদের সম্পর্কে', 'i'));
  for (const doc of ['terms', 'privacy', 'refund'] as const) {
    account.push({
      key: `policy-${doc}`, label: policyLabels[doc], glyph: '§', active: route.name === 'policy' && route.doc === doc,
      onPress: () => { nav.setTab('home'); nav.push({ name: 'policy', doc }); },
    });
  }
  sections.push({ title: "অ্যাকাউন্ট ও সাহায্য", items: account });
  return sections;
}

function HomePlaceholder() {
  const { profile, role } = useApp();
  return (
    <Screen title="অপূর্ণতা" subtitle={`স্বাগতম, ${profile?.nickname ?? 'বন্ধু'}`}>
      <Card dark>
        <H2 light>{role === 'a' ? 'অতিথি অ্যাপ' : 'শ্রোতা অ্যাপ'}</H2>
        <P light>এই সংস্করণে লগইন, প্রোফাইল ও নিরাপত্তা চালু আছে। সেশন, ওয়ালেট ও অন্যান্য ফিচার পরের আপডেটে আসবে।</P>
      </Card>
    </Screen>
  );
}

function WrongApp({ onSignOut }: { onSignOut: () => void }) {
  const { role } = useApp();
  return (
    <Screen title="অপূর্ণতা">
      <Card>
        <H2>{role === 'a' ? 'এই অ্যাপটি অতিথিদের জন্য' : 'এই অ্যাপটি শ্রোতাদের জন্য'}</H2>
        <P>{role === 'a' ? "আপনার অ্যাকাউন্টটি শ্রোতা অ্যাকাউন্ট। অপূর্ণতা শ্রোতা অ্যাপ ব্যবহার করুন।" : "আপনার অ্যাকাউন্টটি শ্রোতা অ্যাকাউন্ট নয়। অপূর্ণতা অতিথি অ্যাপ বা ওয়েবসাইট ব্যবহার করুন।"}</P>
        <Button label="বের হয়ে যান" variant="outline" onPress={onSignOut} />
      </Card>
    </Screen>
  );
}

function ProfileMissing({ onSignOut }: { onSignOut: () => void }) {
  return (
    <Screen title="অপূর্ণতা">
      <Card>
        <P>অ্যাকাউন্টের তথ্য লোড করা যায়নি। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।</P>
        <Button label="বের হয়ে যান" variant="outline" onPress={onSignOut} />
      </Card>
    </Screen>
  );
}


