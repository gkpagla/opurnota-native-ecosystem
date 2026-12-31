import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, AppState, BackHandler, Pressable, Text, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { callNative } from '@opurnota/call-native';
import { Chat } from './src/Chat';
import { Inbox, type Thread } from './src/Inbox';
import { Login } from './src/Login';
import { Money } from './src/Money';
import { UserList, UserProfilePage } from './src/Users';
import { LivePage, useLive } from './src/live';
import { useMoneyData } from './src/moneyData';
import { unregisterAdminPush, useAdminPush } from './src/push';
import { AdminProvider, useAdmin } from './src/session';
import { configured } from './src/supabase';
import { colors } from './src/theme';
import { ChatBubbleIcon, PersonIcon, TakaIcon } from './src/icons';
import { Avatar, Btn, Note } from './src/ui';
import { AuditPage, MenuPage, RatesPage, type MenuTarget } from './src/Menu';

type Tab = 'menu' | 'chat' | 'money' | 'users' | 'me';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function useOverlayAllowed() {
  const [ok, setOk] = useState<boolean>(() => callNative?.canDrawOverlays?.() ?? false);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') setOk(callNative?.canDrawOverlays?.() ?? false); });
    return () => sub.remove();
  }, []);
  return ok;
}

function Shell() {
  const overlayOk = useOverlayAllowed();
  const { status, name, can, signOut } = useAdmin();
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState<Tab>('chat');
  const [menuPage, setMenuPage] = useState<'rates' | 'audit' | null>(null);
  const [usersGroup, setUsersGroup] = useState<'' | 'a' | 'b'>('');
  const [open, setOpen] = useState<{ id: string; name: string; role?: string } | null>(null);
  const showChat = can('support.manage');
  const showMoney = can('payouts.read');
  useAdminPush(status === 'ready');
  const showUsers = can('users.read');
  const showLive = showUsers;
  const [profileId, setProfileId] = useState<string | null>(null);
  const live = useLive(status === 'ready' && showLive);
  const [liveKind, setLiveKind] = useState<'users' | 'sessions' | null>(null);
  const money = useMoneyData(status === 'ready' && showMoney);
  const pendingCount = money.deposit.length + money.withdrawal.length + money.app.filter((r) => r.status === 'pending').length;

  // Tapping a notification: new message opens that chat, new deposit/withdraw opens the money tab.
  const route = useCallback(() => {
    const target = callNative?.takeNotificationTarget();
    if (!target?.conversation_id) return;
    if (target.conversation_id === 'cash') { if (showMoney) { setOpen(null); setTab('money'); } }
    else if (UUID.test(target.conversation_id) && showChat) { setTab('chat'); setOpen({ id: target.conversation_id, name: 'চ্যাট' }); }
  }, [showChat, showMoney]);
  useEffect(() => {
    if (status !== 'ready') return;
    route();
    const sub = callNative?.onNotificationOpen(route);
    return () => sub?.remove();
  }, [status, route]);

  useEffect(() => {
    if (!open && !liveKind && !profileId && !menuPage) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { if (menuPage) setMenuPage(null); else if (open) setOpen(null); else if (liveKind) setLiveKind(null); else setProfileId(null); return true; });
    return () => sub.remove();
  }, [open, liveKind, profileId, menuPage]);

  if (!configured) return <View style={{ flex: 1, padding: 24, justifyContent: 'center' }}><Note tone="error" text="অ্যাপের সার্ভার সংযোগ সেট করা হয়নি।" /></View>;
  if (status === 'loading') return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={colors.brand} /></View>;
  if (status !== 'ready') return <Login />;

  const tabs: { id: Tab; label: string }[] = [
    ...(showUsers ? [{ id: 'menu' as const, label: 'মেনু' }] : []),
    ...(showChat ? [{ id: 'chat' as const, label: 'চ্যাট' }] : []),
    ...(showMoney ? [{ id: 'money' as const, label: 'টাকা' }] : []),
    ...(showUsers ? [{ id: 'users' as const, label: 'ইউজার' }] : []),
    { id: 'me', label: 'আমি' },
  ];
  const active = tabs.some((t) => t.id === tab) ? tab : tabs[0]!.id;

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top, paddingBottom: !open && (liveKind || profileId || menuPage) ? insets.bottom : 0 }}>
      <StatusBar style="dark" />
      <View style={{ flex: 1 }}>
        {active === 'menu' && !menuPage && (
          <MenuPage counts={{ users: live.data?.users.length, sessions: live.data?.sessions.length }}
            onOpen={(t: MenuTarget) => {
              if (t.page === 'rates' || t.page === 'audit') setMenuPage(t.page);
              else if (t.page === 'live') { setTab('users'); setLiveKind(t.kind); }
              else { setUsersGroup(t.group); setProfileId(null); setLiveKind(null); setTab('users'); }
            }} />
        )}
        {active === 'menu' && menuPage === 'rates' && <RatesPage onBack={() => setMenuPage(null)} />}
        {active === 'menu' && menuPage === 'audit' && <AuditPage onBack={() => setMenuPage(null)} />}
        {active === 'users' && liveKind && (
          <LivePage kind={liveKind} live={live} onBack={() => setLiveKind(null)}
            onOpenChat={(id) => { setLiveKind(null); setProfileId(id); }} />
        )}
        {active === 'users' && !liveKind && !profileId && <UserList key={usersGroup} initialGroup={usersGroup} onOpen={setProfileId} />}
        {active === 'users' && !liveKind && profileId && (
          <UserProfilePage id={profileId} canChat={showChat} onBack={() => setProfileId(null)}
            onChat={(p) => { setProfileId(null); setTab('chat'); setOpen(p); }} />
        )}
        {active === 'chat' && (open
          ? <Chat key={open.id} userId={open.id} name={open.name} role={open.role} onBack={() => setOpen(null)} />
          : <Inbox onOpen={(t: Thread) => setOpen({ id: t.user_id, name: t.nickname, role: t.role })} />)}
        {active === 'money' && <Money data={money} />}
        {active === 'me' && (
          <View style={{ padding: 20, gap: 16, alignItems: 'center' }}>
            <Avatar name={name} seed={name} size={84} />
            <Text style={{ fontSize: 20, fontWeight: '800', color: colors.text }}>{name}</Text>
            <Text style={{ color: colors.muted }}>অ্যাডমিন</Text>
            {callNative && (overlayOk
              ? <Note text="চ্যাট হেড চালু আছে।" />
              : <Btn label="চ্যাট হেড চালু করুন" onPress={() => callNative?.openSettings('overlay')} style={{ alignSelf: 'stretch' }} />)}
            {callNative && <Btn label="ব্যাটারি সীমা তুলুন (নোটিফিকেশনের জন্য)" kind="outline" onPress={() => callNative?.openSettings('battery')} style={{ alignSelf: 'stretch' }} />}
            <Btn label="সাইন আউট" kind="outline" style={{ alignSelf: 'stretch' }} onPress={() => void unregisterAdminPush().finally(() => signOut())} />
          </View>
        )}
      </View>
      {!open && !liveKind && !profileId && !menuPage && (
        <View style={{ flexDirection: 'row', backgroundColor: colors.white, borderTopWidth: 1, borderColor: colors.border, paddingBottom: insets.bottom }}>
          {tabs.map((t) => {
            const on = active === t.id;
            const color = on ? colors.brand : colors.muted;
            return (
              <Pressable key={t.id} onPress={() => setTab(t.id)} accessibilityRole="button" accessibilityLabel={t.label}
                style={{ flex: 1, alignItems: 'center', gap: 3, paddingTop: 10, paddingBottom: 8 }}>
                {t.id === 'chat' ? <ChatBubbleIcon color={color} filled={on} /> : t.id === 'money' ? <TakaIcon color={color} /> : t.id === 'users' ? <PersonIcon color={color} /> : t.id === 'menu' ? <Text style={{ fontSize: 22, lineHeight: 24, color }}>☰</Text> : <PersonIcon color={color} />}
                <Text style={{ fontWeight: on ? '800' : '600', fontSize: 12, color }}>{t.label}</Text>
                {t.id === 'money' && pendingCount > 0 ? (
                  <View style={{ position: 'absolute', top: 4, left: '55%', minWidth: 18, height: 18, borderRadius: 9, backgroundColor: colors.orange, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 }}>
                    <Text style={{ color: colors.white, fontSize: 11, fontWeight: '800' }}>{pendingCount}</Text>
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AdminProvider>
        <Shell />
      </AdminProvider>
    </SafeAreaProvider>
  );
}
