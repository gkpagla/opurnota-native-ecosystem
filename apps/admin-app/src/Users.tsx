import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { formatDateTime } from '@opurnota/native-ui/src/admin-kit';
import { supabase } from './supabase';
import { colors } from './theme';
import { BackIcon, PhoneIcon, SearchIcon } from './icons';
import { Avatar, Btn, Card, Note, roleLabel, taka } from './ui';
import { useKeyboardLift } from './keyboard';
import { useAdminCall } from './useAdminCall';
import { AdminCallScreen } from './AdminCallScreen';
import { useAdmin } from './session';
import { AccountActions, CallChatHistory, ListenerLocation, ScreenShareCard, SeparateUsers, WalletCredit, WalletDebit, WhatsAppButtons } from './ProfileActions';

type UserRow = { id: string; nickname: string; role: 'a' | 'b' | 'admin'; is_verified: boolean; balance: number | null; matching_count: number };
type Profile = {
  id: string; nickname: string; role: 'a' | 'b' | 'admin'; is_verified: boolean; language: string | null; registered_at: string;
  phone: string | null; email: string | null; balance: number; total_earned: number; total_spent: number;
  status: 'active' | 'closed' | 'suspended' | 'restricted';
  suspension: { suspended: boolean; reason: string | null; at: string } | null;
};
const PAGE = 25; // fixed by the live function
const STATUS = { active: 'সক্রিয়', closed: 'বন্ধ', suspended: 'সাময়িক বন্ধ', restricted: 'সীমাবদ্ধ' } as const;
const role = (r: string) => (r === 'admin' ? 'অ্যাডমিন' : roleLabel(r));

/** Users & Listeners directory, same functions as the admin website (admin_cash_users, admin_user_profile). View only. */
export function UserList({ header, onOpen, initialGroup = '' }: { header?: React.ReactElement; onOpen: (id: string) => void; initialGroup?: '' | 'a' | 'b' | 'admin' }) {
  const [rows, setRows] = useState<UserRow[]>([]);
  const [search, setSearch] = useState('');
  const [group, setGroup] = useState<'' | 'a' | 'b' | 'admin'>(initialGroup);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [more, setMore] = useState(false);
  const gen = useRef(0);

  const load = useCallback(async (offset: number) => {
    const mine = ++gen.current;
    setBusy(true);
    const { data, error: e } = await supabase.rpc('admin_cash_users', { p_search: search.trim(), p_group: group, p_offset: offset });
    if (mine !== gen.current) return;
    setBusy(false);
    if (e) { setError('তালিকা লোড হয়নি।'); return; }
    setError('');
    const list = (Array.isArray(data) ? data : []) as UserRow[];
    setMore(list.length >= PAGE);
    setRows((prev) => (offset === 0 ? list : [...prev, ...list.filter((r) => !prev.some((p) => p.id === r.id))]));
  }, [search, group]);

  useEffect(() => { const t = setTimeout(() => void load(0), 300); return () => clearTimeout(t); }, [load]);

  return (
    <FlatList data={rows} keyExtractor={(r) => r.id} contentContainerStyle={{ padding: 12, gap: 8 }} keyboardShouldPersistTaps="handled"
      onEndReachedThreshold={0.5} onEndReached={() => { if (more && !busy) void load(rows.length); }}
      ListHeaderComponent={(
        <View style={{ gap: 8 }}>
          {header}
          <Text style={{ fontSize: 26, fontWeight: '800', color: colors.text, paddingHorizontal: 4 }}>ইউজার</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.white, borderRadius: 24, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 14 }}>
            <SearchIcon color={colors.muted} size={18} />
            <TextInput value={search} onChangeText={setSearch} placeholder="নাম বা আইডি খুঁজুন" placeholderTextColor={colors.muted} maxLength={100}
              style={{ flex: 1, minHeight: 44, color: colors.text }} />
          </View>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            {([['', 'সবাই'], ['a', 'গেস্ট'], ['b', 'শ্রোতা'], ['admin', 'অ্যাডমিন']] as const).map(([v, label]) => (
              <Pressable key={v} accessibilityRole="button" onPress={() => setGroup(v)}
                style={{ paddingHorizontal: 16, paddingVertical: 8, borderRadius: 18, borderWidth: 1.5, borderColor: colors.brand, backgroundColor: group === v ? colors.brand : colors.white }}>
                <Text style={{ fontWeight: '700', color: group === v ? colors.white : colors.brandDark }}>{label}</Text>
              </Pressable>
            ))}
          </View>
          {error ? <Note tone="error" text={error} /> : null}
        </View>
      )}
      ListEmptyComponent={busy ? undefined : <Text style={{ color: colors.muted, textAlign: 'center', marginTop: 24 }}>কোনো ইউজার পাওয়া যায়নি।</Text>}
      ListFooterComponent={busy ? <ActivityIndicator color={colors.brand} style={{ margin: 12 }} /> : undefined}
      renderItem={({ item }) => (
        <Card onPress={() => onOpen(item.id)}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Avatar name={item.nickname} seed={item.id} size={42} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '800', fontSize: 16, color: colors.text }} numberOfLines={1}>{item.nickname}{item.is_verified ? ' ✓' : ''}</Text>
              <Text style={{ color: colors.muted, fontSize: 12 }}>{role(item.role)}</Text>
            </View>
            <Text style={{ fontWeight: '800', color: colors.brandDark }}>{taka(item.balance ?? 0)}</Text>
          </View>
        </Card>
      )} />
  );
}

export function UserProfilePage({ id, canChat, onBack, onChat }: {
  id: string; canChat: boolean; onBack: () => void; onChat: (p: { id: string; name: string; role?: string }) => void;
}) {
  const { can } = useAdmin();
  const kb = useKeyboardLift();
  const [user, setUser] = useState<Profile | null | undefined>(undefined);
  const [ok, setOk] = useState('');
  const [tick, setTick] = useState(0);
  const call = useAdminCall(id);
  useEffect(() => {
    let alive = true;
    void supabase.rpc('admin_user_profile', { p_user: id }).then(({ data, error }) => { if (alive) setUser(error ? null : ((data as Profile | null) ?? null)); });
    return () => { alive = false; };
  }, [id, tick]);
  const done = (text: string) => { setOk(text); setTick((t) => t + 1); };
  const inCall = call.phase === 'ringing' || call.phase === 'live';
  const rows: [string, string | null | undefined][] = user ? [
    ['ধরন', role(user.role)], ['যাচাই', user.is_verified ? 'হ্যাঁ' : 'না'], ['ফোন', user.phone], ['ইমেইল', user.email],
    ['ভাষা', user.language], ['রেজিস্ট্রেশন', formatDateTime(user.registered_at)],
  ] : [];
  return (
    <View ref={kb.ref} collapsable={false} style={{ flex: 1 }}>
    {user && (inCall || call.phase === 'done') ? <AdminCallScreen name={user.nickname} seed={user.id} role={role(user.role)} call={call} /> : null}
    <View style={{ flex: 1, padding: 12, gap: 10, paddingBottom: kb.lift }}>
      <Pressable accessibilityRole="button" accessibilityLabel="ফিরে যান" onPress={onBack} hitSlop={10} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <BackIcon color={colors.text} /><Text style={{ fontWeight: '700', color: colors.text }}>ইউজার তালিকা</Text>
      </Pressable>
      {user === undefined ? <ActivityIndicator color={colors.brand} /> : !user ? <Note tone="error" text="প্রোফাইল লোড হয়নি।" /> : (
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10, paddingBottom: 24 }}>
          <View style={{ alignItems: 'center', gap: 6 }}>
            <Avatar name={user.nickname} seed={user.id} size={84} />
            <Text style={{ fontSize: 22, fontWeight: '800', color: colors.text }}>{user.nickname}</Text>
            <Text style={{ color: user.status === 'active' ? colors.brandDark : colors.danger, fontWeight: '700' }}>{STATUS[user.status]}</Text>
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {canChat && user.role !== 'admin' ? <Btn label="চ্যাট" style={{ flex: 1 }} onPress={() => onChat({ id: user.id, name: user.nickname, role: user.role })} /> : null}
            {user.role !== 'admin' ? <Btn label={inCall ? 'কল চলছে' : 'কল করুন'} kind="outline" style={{ flex: 1 }} disabled={inCall} onPress={() => void call.start()} /> : null}
          </View>
          {call.note && call.phase !== 'done' ? <Note text={call.note} /> : null}
          {ok ? <Note text={ok} /> : null}
          <WhatsAppButtons phone={user.phone} />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {([['ব্যালেন্স', user.balance], ['আয়', user.total_earned], ['খরচ', user.total_spent]] as const).map(([l, v]) => (
              <View key={l} style={{ flex: 1, backgroundColor: colors.brandSoft, borderRadius: 14, padding: 10, alignItems: 'center' }}>
                <Text style={{ color: colors.muted, fontSize: 12 }}>{l}</Text>
                <Text style={{ fontWeight: '800', color: colors.brandDark }}>{taka(Number(v))}</Text>
              </View>
            ))}
          </View>
          <Card>
            {rows.map(([l, v]) => (
              <View key={l} style={{ paddingVertical: 4 }}>
                <Text style={{ color: colors.muted, fontSize: 12 }}>{l}</Text>
                <Text style={{ color: colors.text, fontWeight: '600' }}>{v || '—'}</Text>
              </View>
            ))}
          </Card>
          {can('users.manage') && user.role !== 'admin' ? <AccountActions user={user} onDone={done} /> : null}
          {can('support.manage') && user.role !== 'admin' ? <CallChatHistory userId={user.id} /> : null}
          {can('users.manage') && user.role !== 'admin' ? <SeparateUsers user={user} onDone={done} /> : null}
          {user.role === 'admin' ? <Note text="অ্যাডমিন অ্যাকাউন্ট এখান থেকে বদলানো যায় না।" /> : null}
          {user.role === 'a' && can('wallet.adjust') ? <WalletCredit user={user} onDone={done} /> : null}
          {user.role !== 'admin' && can('wallet.adjust') ? <WalletDebit user={user} onDone={done} /> : null}
          {user.role !== 'admin' ? <ListenerLocation userId={user.id} /> : null}
          {user.role !== 'admin' && can('support.manage') ? <ScreenShareCard userId={user.id} /> : null}
          {user.suspension ? (
            <Note text={`${user.suspension.suspended ? 'সর্বশেষ সাসপেন্ড' : 'সর্বশেষ চালু'}: ${formatDateTime(user.suspension.at)}${user.suspension.reason ? ` · ${user.suspension.reason}` : ''}`} />
          ) : null}
        </ScrollView>
      )}
    </View>
    </View>
  );
}
