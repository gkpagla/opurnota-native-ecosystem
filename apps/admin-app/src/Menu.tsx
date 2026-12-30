import { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, ScrollView, Text, View } from 'react-native';
import { supabase } from './supabase';
import { colors } from './theme';
import { BackIcon } from './icons';
import { taka } from './ui';
import { formatDateTime } from '@opurnota/native-ui/src/admin-kit';

export type MenuTarget =
  | { page: 'live'; kind: 'users' | 'sessions' }
  | { page: 'rates' }
  | { page: 'audit' }
  | { page: 'users'; group: '' | 'a' | 'b' };

type Item = { label: string; sub: string; target: MenuTarget };
type Group = { id: string; label: string; items: Item[] };

const GROUPS: Group[] = [
  { id: 'dash', label: 'ড্যাশবোর্ড', items: [
    { label: 'লাইভ ইউজার', sub: 'এখন কারা অনলাইনে', target: { page: 'live', kind: 'users' } },
    { label: 'লাইভ সেশন', sub: 'চলমান কল', target: { page: 'live', kind: 'sessions' } },
    { label: 'রেট', sub: 'অডিও ও ভিডিও কলের রেট', target: { page: 'rates' } },
    { label: 'সাম্প্রতিক অডিট', sub: 'সর্বশেষ অ্যাডমিন কাজ', target: { page: 'audit' } },
  ] },
  { id: 'users', label: 'ইউজার ও শ্রোতা', items: [
    { label: 'সব ইউজার', sub: 'গেস্ট, শ্রোতা, অ্যাডমিন', target: { page: 'users', group: '' } },
    { label: 'শুধু গেস্ট', sub: 'গেস্টদের তালিকা', target: { page: 'users', group: 'a' } },
    { label: 'শুধু শ্রোতা', sub: 'শ্রোতাদের তালিকা', target: { page: 'users', group: 'b' } },
  ] },
];

/** Menu with sub-menus (no cards): tap a group to open its sub-menu, tap a sub-menu to open its own page. */
export function MenuPage({ counts, onOpen }: { counts: { users?: number; sessions?: number }; onOpen: (t: MenuTarget) => void }) {
  const [open, setOpen] = useState<string>('dash');
  return (
    <ScrollView contentContainerStyle={{ padding: 12, gap: 4 }}>
      <Text style={{ fontSize: 26, fontWeight: '800', color: colors.text, paddingHorizontal: 4, paddingBottom: 6 }}>মেনু</Text>
      {GROUPS.map((g) => {
        const on = open === g.id;
        return (
          <View key={g.id}>
            <Pressable accessibilityRole="button" accessibilityLabel={g.label} onPress={() => setOpen(on ? '' : g.id)}
              style={{ flexDirection: 'row', alignItems: 'center', minHeight: 54, paddingHorizontal: 14, borderRadius: 16, backgroundColor: on ? colors.brandSoft : colors.white, borderWidth: 1, borderColor: colors.border }}>
              <Text style={{ flex: 1, fontSize: 16, fontWeight: '800', color: on ? colors.brandDark : colors.text }}>{g.label}</Text>
              <Text style={{ fontSize: 18, color: colors.muted }}>{on ? '▾' : '▸'}</Text>
            </Pressable>
            {on && (
              <View style={{ marginLeft: 14, borderLeftWidth: 2, borderColor: colors.brandSoft, paddingLeft: 8, paddingVertical: 4 }}>
                {g.items.map((i) => {
                  const n = i.target.page === 'live' ? (i.target.kind === 'users' ? counts.users : counts.sessions) : undefined;
                  return (
                    <Pressable key={i.label} accessibilityRole="button" accessibilityLabel={i.label} onPress={() => onOpen(i.target)}
                      style={{ flexDirection: 'row', alignItems: 'center', minHeight: 52, paddingHorizontal: 12, borderBottomWidth: 1, borderColor: colors.border }}>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 15, fontWeight: '700', color: colors.text }}>{i.label}</Text>
                        <Text style={{ fontSize: 12, color: colors.muted }}>{i.sub}</Text>
                      </View>
                      {n !== undefined ? <Text style={{ fontWeight: '800', color: colors.brandDark, marginRight: 8 }}>{n}</Text> : null}
                      <Text style={{ fontSize: 18, color: colors.muted }}>›</Text>
                    </Pressable>
                  );
                })}
              </View>
            )}
          </View>
        );
      })}
    </ScrollView>
  );
}

function Header({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 }}>
      <Pressable accessibilityRole="button" accessibilityLabel="ফিরে যান" onPress={onBack} hitSlop={10}><BackIcon color={colors.text} /></Pressable>
      <Text style={{ fontSize: 22, fontWeight: '800', color: colors.text }}>{title}</Text>
    </View>
  );
}

type Rate = { media: 'audio' | 'video'; customer_paisa: number; listener_paisa: number };
export function RatesPage({ onBack }: { onBack: () => void }) {
  const [rows, setRows] = useState<Rate[] | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    void Promise.resolve(supabase.from('cash_rates').select('media,customer_paisa,listener_paisa').order('media'))
      .then(({ data, error }) => { if (error) setErr(true); else setRows((data as Rate[] | null) ?? []); }).catch(() => setErr(true));
  }, []);
  return (
    <View style={{ flex: 1, padding: 12 }}>
      <Header title="রেট" onBack={onBack} />
      {err ? <Text style={{ color: colors.danger }}>লোড হয়নি।</Text> : !rows ? <ActivityIndicator color={colors.brand} /> : rows.map((r) => (
        <View key={r.media} style={{ paddingVertical: 14, borderBottomWidth: 1, borderColor: colors.border }}>
          <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>{r.media === 'audio' ? 'অডিও কল' : 'ভিডিও কল'}</Text>
          <Text style={{ color: colors.muted }}>গেস্ট {taka(r.customer_paisa)} / মিনিট · শ্রোতা {taka(r.listener_paisa)} / মিনিট</Text>
        </View>
      ))}
    </View>
  );
}

type Audit = { cursor_key: string; actor_name: string | null; action: string; target_id: string | null; created_at: string };
export function AuditPage({ onBack }: { onBack: () => void }) {
  const [rows, setRows] = useState<Audit[] | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    void Promise.resolve(supabase.rpc('admin_audit_log', { p_before_at: null, p_before_key: null, p_limit: 30 }))
      .then(({ data, error }) => { if (error) setErr(true); else setRows((data as Audit[] | null) ?? []); }).catch(() => setErr(true));
  }, []);
  return (
    <View style={{ flex: 1, padding: 12 }}>
      <Header title="সাম্প্রতিক অডিট" onBack={onBack} />
      {err ? <Text style={{ color: colors.danger }}>লোড হয়নি (অনুমতি নাও থাকতে পারে)।</Text> : !rows ? <ActivityIndicator color={colors.brand} /> : (
        <FlatList data={rows} keyExtractor={(r) => r.cursor_key} ListEmptyComponent={<Text style={{ color: colors.muted }}>এখনো কিছু নেই।</Text>}
          renderItem={({ item }) => (
            <View style={{ paddingVertical: 10, borderBottomWidth: 1, borderColor: colors.border }}>
              <Text style={{ fontWeight: '700', color: colors.text }}>{item.action}</Text>
              <Text style={{ color: colors.muted, fontSize: 12 }} numberOfLines={1}>{item.target_id ?? '—'}</Text>
              <Text style={{ color: colors.muted, fontSize: 12 }}>{item.actor_name ?? '—'} · {formatDateTime(item.created_at)}</Text>
            </View>
          )} />
      )}
    </View>
  );
}
