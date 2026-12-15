import { ListState } from '../ListState';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useSignedIn } from '../auth';
import { formatDateTime } from '../format';
import { useNav } from '../nav';
import { Card, H2, LinkText, P, Screen } from '../ui';

type Row = { id: string; body: string; created_at: string };

function useAnnouncements(limit: number) {
  const { supabase, profile } = useSignedIn();
  const audience = profile.role === 'b' ? 'b' : 'a';
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    const { data, error } = await supabase.from('group_announcements')
      .select('id, body, created_at').eq('audience', audience)
      .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(limit);
    setLoading(false);
    setFailed(Boolean(error));
    if (!error) setRows((data ?? []) as Row[]);
  }, [supabase, audience, limit]);
  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 15000);
    return () => clearInterval(timer);
  }, [load]);
  return { rows, loading, failed, load };
}

function List({ rows, loading, failed, load }: { rows: Row[]; loading: boolean; failed: boolean; load: () => Promise<void> }) {
  if (loading) return <ListState state="loading" title="ঘোষণা লোড হচ্ছে…" />;
  if (failed) return <ListState state="error" title="ঘোষণা লোড করা যায়নি" onRetry={() => void load()} />;
  if (rows.length === 0) return <ListState state="empty" title="এখন কোনো ঘোষণা নেই" detail="নতুন ঘোষণা এলে এখানে দেখা যাবে।" />;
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
  const [selected, setSelected] = useState<Row | null>(null);
  if (selected) return <Screen title="নোটিশের বিস্তারিত" onBack={() => setSelected(null)}>
    <Card><H2>নোটিশ</H2><P soft small>{formatDateTime(selected.created_at)}</P><P>{selected.body}</P></Card>
  </Screen>;
  return (
    <Screen title="ঘোষণা" onBack={() => nav.back()} onRefresh={() => void state.load()}>
      <Card>
        {state.loading || state.failed || state.rows.length === 0 ? <List {...state} /> : state.rows.map(row => (
          <Pressable key={row.id} accessibilityRole="button" onPress={() => setSelected(row)}
            style={{ paddingVertical: 12, gap: 6 }}>
            <P bold>{row.body.length > 80 ? row.body.slice(0, 80) + '…' : row.body}</P>
            <P soft small>{formatDateTime(row.created_at)} · বিস্তারিত দেখুন</P>
          </Pressable>
        ))}
      </Card>
  const [refreshing, setRefreshing] = useState(false);
  return (
    <Screen title="ঘোষণা" onBack={() => nav.back()} refreshing={refreshing} onRefresh={() => { setRefreshing(true); void state.load().finally(() => setRefreshing(false)); }}>
      <Card><List {...state} /></Card>
    </Screen>
  );
}

