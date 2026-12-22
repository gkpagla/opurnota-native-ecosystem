import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, Text, TextInput, View, Pressable } from 'react-native';
import { SearchIcon } from './icons';
import { supabase } from './supabase';
import { listTime } from './time';
import { colors } from './theme';
import { Avatar, Note, roleLabel } from './ui';

export type Thread = {
  user_id: string; nickname: string; role: string; body: string; kind: string; created_at: string;
  sender: 'user' | 'admin' | 'system'; unread: number; resolved: boolean; awaiting: boolean;
};

const PAGE = 50; // the server returns up to 51 rows: the 51st only tells us there is another page

const preview = (t: Thread) => {
  if (t.body === 'ছবি' && t.kind === 'message') return 'ছবি';
  const text = t.kind === 'payment' || t.kind === 'withdrawal' ? `৳ ${t.body}` : t.body;
  return text.replace(/\s+/g, ' ');
};

export function Inbox({ onOpen }: { onOpen: (t: Thread) => void }) {
  const [rows, setRows] = useState<Thread[]>([]);
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const [more, setMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const generation = useRef(0);

  const load = useCallback(async () => {
    const mine = ++generation.current;
    const { data, error: e } = await supabase.rpc('admin_support_inbox', { p_search: search.trim(), p_role: '', p_status: '', p_kind: '', p_offset: 0 });
    if (mine !== generation.current) return;
    setBusy(false);
    if (e) { setError('ইনবক্স লোড হয়নি।'); return; }
    setError('');
    const list = (data ?? []) as Thread[];
    setMore(list.length > PAGE);
    setRows(list.slice(0, PAGE));
  }, [search]);

  const loadMore = useCallback(async () => {
    if (!more || loadingMore || busy) return;
    setLoadingMore(true);
    const mine = generation.current;
    const { data, error: e } = await supabase.rpc('admin_support_inbox', { p_search: search.trim(), p_role: '', p_status: '', p_kind: '', p_offset: rows.length });
    setLoadingMore(false);
    if (e || mine !== generation.current) return;
    const list = (data ?? []) as Thread[];
    setMore(list.length > PAGE);
    setRows((prev) => [...prev, ...list.slice(0, PAGE).filter((r) => !prev.some((p) => p.user_id === r.user_id))]);
  }, [more, loadingMore, busy, search, rows.length]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 300);
    return () => clearTimeout(t);
  }, [load]);

  useEffect(() => {
    const channel = supabase.channel('admin-inbox')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'support_messages' }, () => { void load(); })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [load]);

  return (
    <View style={{ flex: 1 }}>
      <View style={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8, gap: 10 }}>
        <Text style={{ fontSize: 26, fontWeight: '800', color: colors.text }}>চ্যাট</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.white, borderRadius: 24, paddingHorizontal: 14, minHeight: 46, borderWidth: 1, borderColor: colors.border }}>
          <SearchIcon color={colors.muted} />
          <TextInput accessibilityLabel="খুঁজুন" value={search} onChangeText={setSearch} placeholder="নাম বা ফোন খুঁজুন" placeholderTextColor={colors.muted}
            style={{ flex: 1, color: colors.text, paddingVertical: 8 }} />
        </View>
        {error ? <Note tone="error" text={error} /> : null}
      </View>
      <FlatList data={rows} keyExtractor={(r) => r.user_id}
        refreshControl={<RefreshControl refreshing={busy} onRefresh={() => void load()} />}
        onEndReached={() => void loadMore()} onEndReachedThreshold={0.4}
        ListFooterComponent={loadingMore ? <ActivityIndicator color={colors.brand} style={{ margin: 16 }} /> : undefined}
        ListEmptyComponent={busy ? undefined : <Text style={{ color: colors.muted, textAlign: 'center', marginTop: 32 }}>কোনো চ্যাট নেই।</Text>}
        renderItem={({ item }) => (
          <Pressable onPress={() => onOpen(item)} android_ripple={{ color: colors.brandSoft }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10 }}>
            <Avatar name={item.nickname} seed={item.user_id} />
            <View style={{ flex: 1, gap: 3 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text numberOfLines={1} style={{ flexShrink: 1, fontWeight: item.unread ? '800' : '700', fontSize: 16, color: colors.text }}>{item.nickname}</Text>
                <View style={{ backgroundColor: item.role === 'b' ? '#FFEDD5' : colors.brandSoft, borderRadius: 8, paddingHorizontal: 7, paddingVertical: 1 }}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: item.role === 'b' ? colors.danger : colors.brandDark }}>{roleLabel(item.role)}</Text>
                </View>
              </View>
              <Text numberOfLines={1} style={{ color: item.unread ? colors.text : colors.muted, fontWeight: item.unread ? '700' : '400', fontSize: 14 }}>
                {item.sender === 'admin' ? 'আপনারা: ' : ''}{preview(item)}
              </Text>
            </View>
            <View style={{ alignItems: 'flex-end', gap: 6 }}>
              <Text style={{ color: item.unread ? colors.brand : colors.muted, fontSize: 12, fontWeight: item.unread ? '700' : '400' }}>{listTime(item.created_at)}</Text>
              {item.unread > 0 ? (
                <View style={{ backgroundColor: colors.brand, borderRadius: 11, minWidth: 22, height: 22, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ color: colors.white, fontWeight: '800', fontSize: 12 }}>{item.unread}</Text>
                </View>
              ) : <View style={{ height: 22 }} />}
            </View>
          </Pressable>
        )} />
    </View>
  );
}
