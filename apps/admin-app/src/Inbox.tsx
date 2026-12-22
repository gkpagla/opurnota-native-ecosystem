import { useCallback, useEffect, useState } from 'react';
import { FlatList, RefreshControl, Text, TextInput, View } from 'react-native';
import { formatTime } from '@opurnota/native-ui/src/admin-kit';
import { supabase } from './supabase';
import { colors } from './theme';
import { Card, Note } from './ui';

export type Thread = {
  user_id: string; nickname: string; role: string; body: string; kind: string; created_at: string;
  sender: 'user' | 'admin' | 'system'; unread: number; resolved: boolean; awaiting: boolean;
};

export function Inbox({ onOpen }: { onOpen: (t: Thread) => void }) {
  const [rows, setRows] = useState<Thread[]>([]);
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);

  const load = useCallback(async () => {
    const { data, error: e } = await supabase.rpc('admin_support_inbox', { p_search: search.trim(), p_role: '', p_status: '', p_kind: '', p_offset: 0 });
    setBusy(false);
    if (e) { setError('ইনবক্স লোড হয়নি।'); return; }
    setError('');
    setRows((data ?? []) as Thread[]);
  }, [search]);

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
    <View style={{ flex: 1, padding: 12, gap: 8 }}>
      <TextInput accessibilityLabel="খুঁজুন" value={search} onChangeText={setSearch} placeholder="নাম বা ফোন খুঁজুন"
        style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 14, paddingHorizontal: 14, minHeight: 46, backgroundColor: colors.white }} />
      {error ? <Note tone="error" text={error} /> : null}
      <FlatList data={rows} keyExtractor={(r) => r.user_id} contentContainerStyle={{ gap: 8 }}
        refreshControl={<RefreshControl refreshing={busy} onRefresh={() => void load()} />}
        ListEmptyComponent={busy ? undefined : <Text style={{ color: colors.muted, textAlign: 'center', marginTop: 24 }}>কোনো চ্যাট নেই।</Text>}
        renderItem={({ item }) => (
          <Card onPress={() => onOpen(item)}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
              <Text style={{ fontWeight: '700', color: colors.text, flexShrink: 1 }}>{item.nickname} · {item.role === 'b' ? 'শ্রোতা' : 'গেস্ট'}</Text>
              <Text style={{ color: colors.muted, fontSize: 12 }}>{formatTime(item.created_at)}</Text>
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
              <Text numberOfLines={1} style={{ color: item.unread ? colors.text : colors.muted, flexShrink: 1, fontWeight: item.unread ? '700' : '400' }}>
                {item.sender === 'admin' ? 'আপনারা: ' : ''}{item.body}
              </Text>
              {item.unread > 0 ? (
                <View style={{ backgroundColor: colors.brand, borderRadius: 10, minWidth: 20, paddingHorizontal: 6, alignItems: 'center' }}>
                  <Text style={{ color: colors.white, fontWeight: '700', fontSize: 12 }}>{item.unread}</Text>
                </View>
              ) : null}
            </View>
          </Card>
        )} />
    </View>
  );
}
