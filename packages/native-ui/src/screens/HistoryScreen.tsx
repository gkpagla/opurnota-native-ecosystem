import { ListState } from '../ListState';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { useSignedIn } from '../auth';
import { count, formatDateTime, formatDuration, taka } from '../format';
import {
  PAGE_SIZE, dhakaBounds, fetchCalls, fetchDepositState, fetchLedgerPage, fetchLedgerTotals,
  type CallItem, type CallMediaFilter, type CallStatusFilter, type DateRange, type DepositRequest,
  type LedgerEntry, type LedgerKind, type WalletFilter,
} from '../history-data';
import { colors } from '../theme';
import { Text } from 'react-native';
import { useNav } from '../nav';
import { Button, Card, Chip, ChipRow, Field, H2, P, Row, Screen } from '../ui';

const callStatus: Record<string, string> = {
  completed: 'সংযুক্ত হয়ে শেষ', not_connected: 'সংযুক্ত হয়নি', ringing: 'রিং হচ্ছে', live: 'সেশন চলছে',
};
const requestStatus: Record<string, string> = { pending: 'অপেক্ষমাণ', approved: 'অনুমোদিত', paid: 'পরিশোধিত', rejected: 'বাতিল' };
const kindLabel: Record<LedgerKind, string> = {
  deposit: 'টাকা জমা', charge: 'সেশন ফি', refund: 'টাকা ফেরত', adjustment: 'অ্যাডমিন সমন্বয়', bonus: 'মাসিক উপহার',
};
const signed = (paisa: number) => `${paisa < 0 ? '−' : ''}${taka(Math.abs(paisa))}`;

function RangeFields({ range, onChange }: { range: DateRange; onChange: (r: DateRange) => void }) {
  const [from, setFrom] = useState(range.from);
  const [to, setTo] = useState(range.to);
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <View style={{ flex: 1 }}><Field label="শুরুর তারিখ" value={from} onChangeText={setFrom} placeholder="2026-12-01" maxLength={10} keyboardType="numbers-and-punctuation" /></View>
        <View style={{ flex: 1 }}><Field label="শেষ তারিখ" value={to} onChangeText={setTo} placeholder="2026-12-31" maxLength={10} keyboardType="numbers-and-punctuation" /></View>
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button style={{ flex: 1 }} variant="ghost" label="তারিখ প্রয়োগ" onPress={() => onChange({ from: from.trim(), to: to.trim() })} />
        <Button style={{ flex: 1 }} variant="outline" label="তারিখ মুছুন" onPress={() => { setFrom(''); setTo(''); onChange({ from: '', to: '' }); }} />
      </View>
    </View>
  );
}

function CallsTab() {
  const { supabase, profile } = useSignedIn();
  const [media, setMedia] = useState<CallMediaFilter>('all');
  const [status, setStatus] = useState<CallStatusFilter>('all');
  const [range, setRange] = useState<DateRange>({ from: '', to: '' });
  const [items, setItems] = useState<CallItem[]>([]);
  const [cursor, setCursor] = useState<string | undefined>();
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const load = useCallback(async (more: boolean) => {
    setLoading(true);
    setError(false);
    try {
      const res = await fetchCalls(supabase, profile.id, { media, status, range }, more ? cursor : undefined);
      setItems((prev) => (more ? [...prev, ...res.items] : res.items));
      setCursor(res.nextCursor);
      setHasMore(res.hasMore);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [supabase, profile.id, media, status, range, cursor]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void load(false); }, [media, status, range]);

  return (
    <Card>
      <H2>সেশন ইতিহাস</H2>
      <P soft small>সেশনের ধরন, সময় ও ফি এখানে দেখুন।</P>
      <View style={{ flexDirection: 'row', gap: 6 }}>
        {([['all', 'সব ধরন'], ['audio', 'ভয়েস'], ['video', 'ভিডিও']] as const).map(([v, l]) => <Chip key={v} label={l} active={media === v} onPress={() => setMedia(v)} />)}
      </View>
      <ChipRow scroll gap={6}>
        {([['all', 'সব অবস্থা'], ['completed', 'সংযুক্ত'], ['not_connected', 'সংযুক্ত হয়নি'], ['pending', 'চলমান']] as const).map(([v, l]) => <Chip key={v} label={l} active={status === v} onPress={() => setStatus(v)} />)}
      </ChipRow>
      <RangeFields range={range} onChange={setRange} />
      {error && <ListState state="error" title="সেশন ইতিহাস লোড করা যায়নি" onRetry={() => void load(false)} />}
      {loading && items.length === 0 && <ListState state="loading" title="সেশন ইতিহাস লোড হচ্ছে…" />}
      {error && <><Banner text="সেশন ইতিহাস লোড করা যায়নি। আবার চেষ্টা করুন।" /><Button variant="outline" label="আবার চেষ্টা করুন" onPress={() => void load(false)} /></>}
      {loading && items.length === 0 && <P soft>সেশন ইতিহাস লোড হচ্ছে…</P>}
      {!loading && !error && items.length === 0 && (
        <ListState state="empty" title={media !== 'all' || status !== 'all' || range.from || range.to ? 'এই ফিল্টারে কোনো সেশন নেই' : 'এখনও কোনো সেশনের রেকর্ড নেই'} detail="সেশনের তথ্য এখানে দেখা যাবে।" />
      )}
      {items.map((c) => {
        const settled = c.chargePaisa !== null;
        const details = [
          formatDateTime(c.at),
          callStatus[c.status] ?? c.status,
          c.connectedSeconds !== null ? `সংযুক্ত: ${formatDuration(c.connectedSeconds)}` : '',
          c.freeUsed !== null ? `ফ্রি: ${formatDuration(c.freeUsed)}${c.freeAllocated > 0 ? ` / বরাদ্দ ${formatDuration(c.freeAllocated)}` : ''}` : '',
          c.paidSeconds !== null ? `পেইড: ${formatDuration(c.paidSeconds)}` : '',
          settled ? 'কাটা হয়েছে' : 'নিষ্পত্তি হয়নি',
        ].filter(Boolean).join(' · ');
        return <Row key={c.id} left={c.media === 'video' ? 'ভিডিও সেশন' : c.media === 'audio' ? 'অডিও সেশন' : 'সেশন'} sub={details}
          right={settled ? (c.chargePaisa ? `−${taka(c.chargePaisa)}` : taka(0)) : '—'} />;
      })}
      {hasMore && <Button variant="outline" label="আরও দেখুন" busy={loading} onPress={() => void load(true)} />}
    </Card>
  );
}

function WalletTab() {
  const { supabase, profile } = useSignedIn();
  const [filter, setFilter] = useState<WalletFilter>('all');
  const [range, setRange] = useState<DateRange>({ from: '', to: '' });
  const [entries, setEntries] = useState<LedgerEntry[]>([]);
  const [requests, setRequests] = useState<DepositRequest[]>([]);
  const [credited, setCredited] = useState<Set<string>>(new Set());
  const [totals, setTotals] = useState<Record<LedgerKind, number> | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const load = useCallback(async (more: boolean) => {
    setLoading(true);
    setError(false);
    try {
      const before = more ? entries[entries.length - 1]?.id : undefined;
      const [page, deposits, sums] = await Promise.all([
        fetchLedgerPage(supabase, profile.id, filter, range, before),
        more ? Promise.resolve(null) : fetchDepositState(supabase, profile.id),
        more ? Promise.resolve(null) : fetchLedgerTotals(supabase, profile.id),
      ]);
      setEntries((prev) => (more ? [...prev, ...page.entries] : page.entries));
      setHasMore(page.hasMore);
      if (deposits) { setRequests(deposits.requests); setCredited(deposits.credited); }
      if (sums) setTotals(sums);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [supabase, profile.id, filter, range, entries]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void load(false); }, [filter, range]);

  type Item = { key: string; at: string; entry?: LedgerEntry; request?: DepositRequest };
  const items = useMemo<Item[]>(() => {
    const byId = new Map(requests.map((r) => [r.id, r]));
    const list: Item[] = entries.map((entry) => ({
      key: `l${entry.id}`, at: entry.created_at, entry, request: entry.kind === 'deposit' ? byId.get(entry.source) : undefined,
    }));
    if (filter === 'all' || filter === 'deposit') {
      const { start, end } = dhakaBounds(range);
      const oldest = entries[entries.length - 1]?.created_at;
      for (const r of requests) {
        if (credited.has(r.id)) continue;
        if ((start && r.created_at < start) || (end && r.created_at >= end)) continue;
        if (hasMore && oldest && r.created_at < oldest) continue;
        list.push({ key: `r${r.id}`, at: r.created_at, request: r });
      }
    }
    return list.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  }, [entries, requests, credited, filter, range, hasMore]);
  const pending = requests.filter((r) => r.status === 'pending').length;

  return (
    <>
      {totals && (
        <Card>
          <H2>মোট হিসাব</H2>
          <Row left="মোট জমা" right={taka(Math.abs(totals.deposit))} />
          <Row left="মোট সেশন ফি" right={taka(Math.abs(totals.charge))} />
          <Row left="মোট ফেরত" right={taka(Math.abs(totals.refund))} />
          <Row left="সমন্বয় ও উপহার" right={signed(totals.adjustment + totals.bonus)} />
          <P soft small>{`মোট হিসাব শুধু ওয়ালেট লেজার থেকে। রিকোয়েস্ট এখানে যোগ হয় না${pending > 0 ? ` (অপেক্ষমাণ রিকোয়েস্ট: ${count(pending)}টি)` : ''}।`}</P>
        </Card>
      )}
      <Card>
        <H2>ওয়ালেটের ইতিহাস</H2>
        <ChipRow scroll gap={6}>
          {([['all', 'সব'], ['deposit', 'জমা'], ['charge', 'সেশন ফি'], ['refund', 'ফেরত'], ['adjustment', 'সমন্বয়']] as const)
            .map(([v, l]) => <Chip key={v} label={l} active={filter === v} onPress={() => setFilter(v)} />)}
        </ChipRow>
        <RangeFields range={range} onChange={setRange} />
        {error && <ListState state="error" title="ওয়ালেটের ইতিহাস লোড করা যায়নি" onRetry={() => void load(false)} />}
        {loading && items.length === 0 && <ListState state="loading" title="ওয়ালেটের ইতিহাস লোড হচ্ছে…" />}
        {error && <><Banner text="ওয়ালেটের ইতিহাস লোড করা যায়নি। আবার চেষ্টা করুন।" /><Button variant="outline" label="আবার চেষ্টা করুন" onPress={() => void load(false)} /></>}
        {loading && items.length === 0 && <P soft>ওয়ালেটের ইতিহাস লোড হচ্ছে…</P>}
        {!loading && !error && items.length === 0 && (
          <ListState state="empty" title={filter !== 'all' || range.from || range.to ? 'এই ফিল্টারে কোনো লেনদেন নেই' : 'এখনও কোনো লেনদেন নেই'} detail="লেনদেনের তথ্য এখানে দেখা যাবে।" />
        )}
        {items.map((it) => it.entry
          ? <Row key={it.key} left={kindLabel[it.entry.kind] ?? it.entry.kind}
              sub={[formatDateTime(it.at), it.request ? `রিকোয়েস্ট: ${requestStatus[it.request.status] ?? it.request.status}` : '', it.entry.note].filter(Boolean).join(' · ')}
              right={signed(it.entry.paisa)} />
          : <Row key={it.key} left="টাকা যোগের রিকোয়েস্ট"
              sub={`${formatDateTime(it.at)} · ${requestStatus[it.request?.status ?? ''] ?? ''} · ব্যালেন্সে যোগ হয়নি`}
              right={taka(it.request?.paisa ?? 0)} />)}
        {hasMore && <Button variant="outline" label="আরও দেখুন" busy={loading} onPress={() => void load(true)} />}
      </Card>
      <P soft small>{`প্রতি পাতায় ${count(PAGE_SIZE)}টি। অনুমোদিত রিকোয়েস্ট ও তার জমা একটি সারিতে দেখানো হয়।`}</P>
    </>
  );
}

/** Guest-only detailed history of calls and wallet, as on the live /history page. */
export function HistoryScreen() {
  const nav = useNav();
  const [tab, setTab] = useState<'calls' | 'wallet'>('calls');
  return (
    <Screen title="বিস্তারিত ইতিহাস" subtitle="আপনার সেশন ও ওয়ালেটের সব তথ্য" onBack={() => nav.back()}>
      <View style={{ backgroundColor: colors.tealSoft, borderRadius: 16, padding: 12 }}>
        <Text style={{ color: colors.brandDark, fontWeight: '700' }}>গেস্ট হিসাব</Text>
        <P soft small>তারিখ ও ধরন অনুযায়ী হিসাব বেছে নিন।</P>
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Chip label="সেশন ইতিহাস" active={tab === 'calls'} onPress={() => setTab('calls')} />
        <Chip label="ওয়ালেটের ইতিহাস" active={tab === 'wallet'} onPress={() => setTab('wallet')} />
      </View>
      {tab === 'calls' ? <CallsTab /> : <WalletTab />}
    </Screen>
  );
}

