import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Appearance, Pressable, Text, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppProvider, useApp } from './auth';
import { readNativeConfig, type AppRole } from './config';
import { NavProvider, useNav, type TabKey } from './nav';
import { BiometricGate } from './security';
import { getSupabase } from './supabase';
import { colors, currentScheme } from './theme';
import { Banner, Button, Card, H2, Loading, P, Screen } from './ui';
import { LoginScreen, RegisterScreen } from './screens/AuthScreens';
import { AboutScreen, SafetyScreen } from './screens/InfoScreens';
import { ProfileScreen } from './screens/ProfileScreen';
import { AnnouncementsScreen } from './screens/Announcements';
import { HistoryScreen } from './screens/HistoryScreen';
import { BookingSessionScreen } from './booking/BookingSessionScreen';
import { CallProvider } from './call/CallProvider';
import { CallOverlay } from './call/CallScreens';
import { AppUpdateGate } from './app-update';
import { V3Provider } from './v3';
import { KycScreen, ListenerProfileEditor, PayoutScreen } from './payout/PayoutScreens';
import { ConsentGate } from './v3-screens';

export interface OpurnotaAppProps {
  role: AppRole;
  appVersion: string;
  logo?: number;
  /** Role-specific signed-in tab screens. Missing tabs are hidden. */
  tabs?: Partial<Record<TabKey, () => ReactNode>>;
}

const tabLabels: Record<TabKey, string> = { home: 'হোম', booking: 'বুকিং', wallet: 'ওয়ালেট', support: 'লাইভ চ্যাট', profile: 'প্রোফাইল' };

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
            <Root {...props} />
          </AppProvider>
        ) : (
          <Screen title="অপূর্নতা"><Banner text={config.reason} /></Screen>
        )}
      </AppUpdateGate>
    </SafeAreaProvider>
  );
}

function Root(props: OpurnotaAppProps) {
  const { session, profile, loading, role, signOut } = useApp();
  if (loading) return <Loading />;
  if (!session) {
    return <NavProvider initial={{ name: 'login' }}><SignedOut logo={props.logo} /></NavProvider>;
  }
  if (!profile) return <ProfileMissing onSignOut={() => void signOut()} />;
  if (profile.role !== role) return <WrongApp onSignOut={() => void signOut()} />;
  return (
    <BiometricGate onSignOut={() => void signOut()}>
      <NavProvider initial={{ name: 'tab', tab: 'home' }}>
        <V3Provider>
          <ConsentGate>
            <CallProvider>
              <SignedIn tabs={props.tabs} />
              <CallOverlay role={props.role} />
            </CallProvider>
          </ConsentGate>
        </V3Provider>
      </NavProvider>
    </BiometricGate>
  );
}

function SignedOut({ logo }: { logo?: number }) {
  const { route } = useNav();
  if (route.name === 'register') return <RegisterScreen />;
  if (route.name === 'about') return <AboutScreen />;
  if (route.name === 'safety') return <SafetyScreen />;
  return <LoginScreen logo={logo} />;
}

function SignedIn({ tabs }: { tabs?: OpurnotaAppProps['tabs'] }) {
  const { route } = useNav();
  const { config } = useApp();
  // Booking runs on demo data until staging is approved, so it never shows in a production build.
  const bookingOn = config.environment !== 'production';
  if (route.name === 'about') return <AboutScreen />;
  if (route.name === 'safety') return <SafetyScreen />;
  if (route.name === 'announcements') return <AnnouncementsScreen />;
  if (route.name === 'history') return <HistoryScreen />;
  if (route.name === 'booking-session' && bookingOn) return <BookingSessionScreen bookingId={route.bookingId} />;
  // Step 8 screens run on demo data until staging is ready, so they are sandbox-only too.
  if (route.name === 'kyc' && bookingOn) return <KycScreen />;
  if (route.name === 'payout' && bookingOn) return <PayoutScreen />;
  if (route.name === 'listener-profile' && bookingOn) return <ListenerProfileEditor />;
  const tab = route.name === 'tab' && (route.tab !== 'booking' || bookingOn) ? route.tab : 'home';
  const available = (Object.keys(tabLabels) as TabKey[]).filter((k) => (k === 'profile' || k === 'home' || tabs?.[k]) && (k !== 'booking' || bookingOn));
  const body = tab === 'profile' ? <ProfileScreen /> : tabs?.[tab]?.() ?? <HomePlaceholder />;
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={{ flex: 1 }}>{body}</View>
      <TabBar active={tab} tabs={available} />
    </View>
  );
}

function TabBar({ active, tabs }: { active: TabKey; tabs: TabKey[] }) {
  const { setTab } = useNav();
  const insets = useSafeAreaInsets();
  return (
    <View accessibilityRole="tablist" style={{
      flexDirection: 'row', backgroundColor: colors.deep, paddingBottom: Math.max(insets.bottom, 8), paddingTop: 8, paddingHorizontal: 8, gap: 6,
    }}>
      {tabs.map((key) => {
        const on = key === active;
        return (
          <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => setTab(key)}
            style={{ flex: 1, minHeight: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? colors.mint : 'transparent' }}>
            <Text style={{ color: on ? colors.deep : colors.onDeep, fontWeight: on ? '800' : '600', fontSize: 12 }}>{tabLabels[key]}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function HomePlaceholder() {
  const { profile, role } = useApp();
  return (
    <Screen title="অপূর্নতা" subtitle={`স্বাগতম, ${profile?.nickname ?? 'বন্ধু'}`}>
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
    <Screen title="অপূর্নতা">
      <Card>
        <H2>{role === 'a' ? 'এই অ্যাপটি অতিথিদের জন্য' : 'এই অ্যাপটি শ্রোতাদের জন্য'}</H2>
        <P>{role === 'a' ? 'আপনার একাউন্টটি শ্রোতা একাউন্ট। অপূর্নতা শ্রোতা অ্যাপ ব্যবহার করুন।' : 'আপনার একাউন্টটি শ্রোতা একাউন্ট নয়। অপূর্নতা অতিথি অ্যাপ বা ওয়েবসাইট ব্যবহার করুন।'}</P>
        <Button label="বের হয়ে যান" variant="outline" onPress={onSignOut} />
      </Card>
    </Screen>
  );
}

function ProfileMissing({ onSignOut }: { onSignOut: () => void }) {
  return (
    <Screen title="অপূর্নতা">
      <Card>
        <P>একাউন্টের তথ্য লোড করা যায়নি। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।</P>
        <Button label="বের হয়ে যান" variant="outline" onPress={onSignOut} />
      </Card>
    </Screen>
  );
}
