import { useCallback, useEffect, useState } from 'react';
import { AppState, Pressable, View } from 'react-native';
import { useSignedIn } from '../auth';
import { formatDateTime } from '../format';
import { useNav } from '../nav';
import { Card, H2, LinkText, P, Screen } from '../ui';

type Row = { id: string; body: string; created_at: string };

const NOTICE_LIFETIME_MS = 72 * 60 * 60 * 1000;

function expiresAt(row: Row) {
  return Date.parse(row.created_at) + NOTICE_LIFETIME_MS;
}

function useAnnouncements(limit: number) {
  const { supabase, profile } = useSignedIn();
  const audience = profile.role === 'b' ? 'b' : 'a';
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    const { data, error } = await supabase.from('group_announcements')
      .select('id, body, created_at').eq('audience', audience)
      .gt('created_at', new Date(Date.now() - NOTICE_LIFETIME_MS).toISOString())
      .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(limit);
    setLoading(false);
    setFailed(Boolean(error));
    if (!error) {
      const now = Date.now();
      setRows(((data ?? []) as Row[]).filter(row => expiresAt(row) > now));
    }
  }, [supabase, audience, limit]);
  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 15000);
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') {
        const now = Date.now();
        setRows(current => current.filter(row => expiresAt(row) > now));
        void load();
      }
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [load]);
  useEffect(() => {
    if (rows.length === 0) return;
    const nextExpiry = Math.min(...rows.map(expiresAt));
    const timer = setTimeout(() => {
      const now = Date.now();
      setRows(current => current.filter(row => expiresAt(row) > now));
    }, Math.max(0, nextExpiry - Date.now()));
    return () => clearTimeout(timer);
  }, [rows]);
  return { rows, loading, failed, load };
}

function List({ rows, loading, failed }: { rows: Row[]; loading: boolean; failed: boolean }) {
  if (loading) return <P soft>ঘোষণা লোড হচ্ছে…</P>;
  if (failed) return <P soft>ঘোষণা লোড করা যায়নি।</P>;
  if (rows.length === 0) return <P soft>এখন কোনো ঘোষণা নেই।</P>;
  return (
    <View style={{ gap: 10 }}>
      {rows.map((row) => (
        <View key={row.id} style={{ borderLeftWidth: 3, borderLeftColor: '#14B8A6', paddingLeft: 10 }}>
          <P>{row.body}</P>
          <P soft small>{formatDateTime(row.created_at)}</P>
        </View>
      ))}
    </View>
  );
}

/** Home notice board (live web "অপূর্ণতার নোটিশ বোর্ড"). */
export function NoticeBoard() {
  const nav = useNav();
  const state = useAnnouncements(3);
  return (
    <Card>
      <H2>📢 অপূর্ণতার নোটিশ বোর্ড</H2>
      <List {...state} />
      <LinkText label="সব ঘোষণা দেখুন" onPress={() => nav.push({ name: 'announcements' })} />
    </Card>
  );
}

export function AnnouncementsScreen() {
  const nav = useNav();
  const state = useAnnouncements(50);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = state.rows.find(row => row.id === selectedId);
  if (selected) return <Screen title="নোটিশের বিস্তারিত" onBack={() => setSelectedId(null)}>
    <Card><H2>নোটিশ</H2><P soft small>{formatDateTime(selected.created_at)}</P><P>{selected.body}</P></Card>
  </Screen>;
  return (
    <Screen title="ঘোষণা" onBack={() => nav.back()} onRefresh={() => void state.load()}>
      <Card>
        {state.loading || state.failed || state.rows.length === 0 ? <List {...state} /> : state.rows.map(row => (
          <Pressable key={row.id} accessibilityRole="button" onPress={() => setSelectedId(row.id)}
            style={{ paddingVertical: 12, gap: 6 }}>
            <P bold>{row.body.length > 80 ? row.body.slice(0, 80) + '…' : row.body}</P>
            <P soft small>{formatDateTime(row.created_at)} · বিস্তারিত দেখুন</P>
          </Pressable>
        ))}
      </Card>
    </Screen>
  );
}
