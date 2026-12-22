import { useEffect, useState } from 'react';
import { AppState, FlatList, Pressable, Text, View } from 'react-native';
import { supabase } from './supabase';
import { colors } from './theme';
import { BackIcon } from './icons';
import { Avatar, Card } from './ui';
import { clockTime } from './time';

export type LiveUser = { id: string; nickname: string; role: 'a' | 'b' };
export type LiveSession = { id: string; guest_id: string; guest_name: string; listener_id: string; listener_name: string; media: string; started_at: string };
type Snapshot = { server_now: string; users: LiveUser[]; sessions: LiveSession[] };

/** Same RPC as the admin website. Polls every 10 s, only while the app is on screen. */
export function useLive(enabled: boolean) {
  const [data, setData] = useState<Snapshot | null>(null);
  const [error, setError] = useState(false);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    let pending = false;
    let offset = 0;
    const refresh = async () => {
      if (pending || AppState.currentState !== 'active') return;
      pending = true;
      try {
        const { data: r, error: e } = await supabase.rpc('admin_live_monitoring');
        if (!alive) return;
        if (e || !r || !Array.isArray(r.users) || !Array.isArray(r.sessions)) { setError(true); return; }
        const snap = r as Snapshot;
        offset = Date.parse(snap.server_now) - Date.now();
        setNow(Date.now() + offset);
        setData(snap); setError(false);
      } catch { if (alive) setError(true); } finally { pending = false; }
    };
    void refresh();
    const poll = setInterval(() => void refresh(), 10_000);
    const clock = setInterval(() => setNow(Date.now() + offset), 1000);
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') void refresh(); });
    return () => { alive = false; clearInterval(poll); clearInterval(clock); sub.remove(); };
  }, [enabled]);
  return { data, error, now };
}

export const elapsed = (start: string, now: number) => {
  const s = Math.max(0, Math.floor((now - Date.parse(start)) / 1000)) || 0;
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((n) => String(n).padStart(2, '0')).join(':');
};

const roleName = (r: 'a' | 'b') => (r === 'a' ? 'গেস্ট' : 'শ্রোতা');

export function LiveCard({ live, onOpen }: { live: ReturnType<typeof useLive>; onOpen: (k: 'users' | 'sessions') => void }) {
  const items = [
    { k: 'users' as const, label: 'লাইভ ইউজার', n: live.data?.users.length },
    { k: 'sessions' as const, label: 'লাইভ সেশন', n: live.data?.sessions.length },
  ];
  return (
    <View style={{ marginHorizontal: 12, marginBottom: 8, padding: 12, borderRadius: 18, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: live.error ? colors.danger : '#22C55E' }} />
        <Text style={{ fontWeight: '800', color: colors.text }}>লাইভ মনিটরিং</Text>
        {live.error ? <Text style={{ color: colors.danger, fontSize: 12 }}>লোড হয়নি</Text> : null}
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {items.map((i) => (
          <Pressable key={i.k} accessibilityRole="button" accessibilityLabel={i.label} onPress={() => onOpen(i.k)}
            style={{ flex: 1, backgroundColor: colors.brandSoft, borderRadius: 14, padding: 10 }}>
            <Text style={{ color: colors.muted, fontSize: 12 }}>{i.label}</Text>
            <Text style={{ fontSize: 26, fontWeight: '800', color: colors.brandDark }}>{i.n ?? '—'}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

export function LivePage({ kind, live, onBack, onOpenChat }: {
  kind: 'users' | 'sessions'; live: ReturnType<typeof useLive>; onBack: () => void;
  onOpenChat?: (id: string, name: string, role?: string) => void;
}) {
  const [role, setRole] = useState<'all' | 'a' | 'b'>('all');
  const { data, error, now } = live;
  const users = (data?.users ?? []).filter((u) => role === 'all' || u.role === role);
  const tap = (id: string, name: string, r?: string) => (onOpenChat ? () => onOpenChat(id, name, r) : undefined);
  return (
    <View style={{ flex: 1, padding: 12, gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Pressable accessibilityRole="button" accessibilityLabel="ফিরে যান" onPress={onBack} hitSlop={10}><BackIcon color={colors.text} /></Pressable>
        <Text style={{ fontSize: 22, fontWeight: '800', color: colors.text, flex: 1 }}>{kind === 'users' ? 'লাইভ ইউজার' : 'লাইভ সেশন'}</Text>
        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: error ? colors.danger : '#22C55E' }} />
        <Text style={{ color: colors.muted, fontSize: 12 }}>প্রতি ১০ সেকেন্ডে</Text>
      </View>
      {kind === 'users' && (
        <View style={{ flexDirection: 'row', gap: 6 }}>
          {([['all', 'সবাই'], ['a', 'গেস্ট'], ['b', 'শ্রোতা']] as const).map(([v, label]) => (
            <Pressable key={v} accessibilityRole="button" onPress={() => setRole(v)}
              style={{ paddingHorizontal: 16, paddingVertical: 8, borderRadius: 18, borderWidth: 1.5, borderColor: colors.brand, backgroundColor: role === v ? colors.brand : colors.white }}>
              <Text style={{ fontWeight: '700', color: role === v ? colors.white : colors.brandDark }}>{label}</Text>
            </Pressable>
          ))}
        </View>
      )}
      {error && !data ? <Text style={{ color: colors.danger }}>লাইভ তথ্য লোড হয়নি। আবার চেষ্টা হচ্ছে।</Text> : null}
      {kind === 'users' ? (
        <FlatList data={users} keyExtractor={(u) => u.id} contentContainerStyle={{ gap: 8 }}
          ListEmptyComponent={data ? <Text style={{ color: colors.muted, textAlign: 'center', marginTop: 24 }}>এখন কেউ অনলাইনে নেই।</Text> : undefined}
          renderItem={({ item }) => (
            <Card onPress={tap(item.id, item.nickname, item.role)}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Avatar name={item.nickname} seed={item.id} size={42} />
                <Text style={{ flex: 1, fontWeight: '800', fontSize: 16, color: colors.text }} numberOfLines={1}>{item.nickname}</Text>
                <Text style={{ color: colors.brandDark, fontWeight: '700' }}>{roleName(item.role)}</Text>
              </View>
            </Card>
          )} />
      ) : (
        <FlatList data={data?.sessions ?? []} keyExtractor={(s) => s.id} contentContainerStyle={{ gap: 8 }}
          ListEmptyComponent={data ? <Text style={{ color: colors.muted, textAlign: 'center', marginTop: 24 }}>এখন কোনো সেশন চলছে না।</Text> : undefined}
          renderItem={({ item }) => (
            <Card>
              <Text style={{ fontWeight: '800', fontSize: 16, color: colors.text }}>
                <Text onPress={tap(item.guest_id, item.guest_name, 'a')} style={{ color: colors.brandDark }}>{item.guest_name}</Text>
                {' · '}
                <Text onPress={tap(item.listener_id, item.listener_name, 'b')} style={{ color: colors.brandDark }}>{item.listener_name}</Text>
              </Text>
              <Text style={{ color: colors.muted, fontSize: 12 }}>{item.media === 'video' ? 'ভিডিও' : 'অডিও'} · শুরু {clockTime(item.started_at)}</Text>
              <Text style={{ fontSize: 24, fontWeight: '800', color: colors.brandDark, fontVariant: ['tabular-nums'] }}>{elapsed(item.started_at, now)}</Text>
            </Card>
          )} />
      )}
    </View>
  );
}
