import { ListState } from '../ListState';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { normalizeBanglaDigits, parseTaka } from '@opurnota/shared-core';
import { useSignedIn } from '../auth';
import { connectedSeconds, count, formatDate, formatDateTime, ledgerKinds, taka } from '../format';
import { useNav } from '../nav';
import { randomId } from '../supabase';
import { colors } from '../theme';
import { Banner, Button, Card, Chip, ChipRow, Field, H2, LinkText, P, Row, Screen } from '../ui';
import { ListenerEarnings } from './ListenerEarnings';
import { PayAutoCard, type PayNumber } from './PayAutoCard';
import { SupportChat } from './SupportScreen';
import { WithdrawRulesCard } from '../payout/WithdrawRules';

type Request = { id: string; paisa: number; status: string; created_at: string; ref: string | null; due_on: string | null };
type Entry = { id: number; kind: string; paisa: number; created_at: string; note: string };
type Earning = { id: number; paisa: number; created_at: string; source: string };
type SettledCall = { id: string; media: string; media_at: string | null; stop_at: string | null; closed_at: string | null };

const filters = [['all', 'সব'], ['waiting', 'অপেক্ষমাণ'], ['done', 'সম্পন্ন'], ['rejected', 'বাতিল']] as const;
type Filter = (typeof filters)[number][0];
const statuses: Record<string, string> = { pending: 'অপেক্ষমাণ', approved: 'অনুমোদিত', paid: 'পরিশোধিত', rejected: 'বাতিল' };
const methods = [['bkash', 'বিকাশ'], ['nagad', 'নগদ'], ['rocket', 'রকেট']] as const;

/** Wallet in taka: balance, add-money (guest) or withdrawal (listener) request, request status and ledger. */
export function WalletScreen() {
  const { supabase, profile } = useSignedIn();
  const nav = useNav();
  const insets = useSafeAreaInsets();
  const id = profile.id;
  const listener = profile.role === 'b';
  const [balance, setBalance] = useState<number | null>(null);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<(typeof methods)[number][0]>('bkash');
  const [account, setAccount] = useState('');
  const [requests, setRequests] = useState<Request[] | null>(null);
  const [requestsError, setRequestsError] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [ledger, setLedger] = useState<Entry[]>([]);
  const [earnings, setEarnings] = useState<Earning[] | null>(null);
  const [settled, setSettled] = useState<Record<string, SettledCall>>({});
  const [historyError, setHistoryError] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [chat, setChat] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const attempt = useRef<{ key: string; id: string } | undefined>(undefined);
  // Auto payment (admin switch). Any error or OFF = the old add-money card below, unchanged.
  const [payAuto, setPayAuto] = useState<PayNumber[]>([]);
  const [payAutoKnown, setPayAutoKnown] = useState(false);   // until the switch is read, no request form is shown (no empty request from a half-loaded page)
  useEffect(() => {
    if (listener) return;
    void Promise.resolve(supabase.rpc('pay_auto_public')).then(({ data }) => {
      const d = data as { enabled?: boolean; numbers?: PayNumber[] } | null;
      setPayAuto(d?.enabled && Array.isArray(d.numbers) ? d.numbers : []); setPayAutoKnown(true);
    }, () => { setPayAuto([]); setPayAutoKnown(true); });
  }, [listener, supabase]);

  const paisa = parseTaka(amount);
  const validWithdrawal = listener && paisa !== null && paisa >= 10000 && paisa <= 100000000;
  const remaining = validWithdrawal && balance !== null && paisa !== null ? balance - paisa : null;

  const load = useCallback(async () => {
    const results = await Promise.all([
      supabase.from('cash_wallets').select('balance_paisa').eq('user_id', id).maybeSingle(),
      supabase.from('cash_requests').select('id,paisa,status,created_at,ref,due_on').eq('user_id', id).order('created_at', { ascending: false }).limit(30),
      supabase.from('cash_ledger').select('id,kind,paisa,created_at,note').eq('user_id', id).order('id', { ascending: false }).limit(30),
    ]);
    const [wallet, reqs, entries] = results;
    setLoadError(results.some((r) => Boolean(r.error)));
    if (!wallet.error) setBalance(Number((wallet.data as { balance_paisa?: number } | null)?.balance_paisa ?? 0));
    setRequestsError(Boolean(reqs.error));
    if (reqs.data) setRequests(reqs.data as Request[]);
    if (entries.data) setLedger((entries.data as Entry[]).map((e) => ({ ...e, paisa: Number(e.paisa) })));
  }, [supabase, id]);

  const loadEarnings = useCallback(async () => {
    if (!listener) return;
    const { data, error: e } = await supabase.from('cash_ledger').select('id,paisa,created_at,source')
      .eq('user_id', id).eq('kind', 'earning').order('id', { ascending: false }).limit(30);
    if (e) { setHistoryError(true); return; }
    const rows = (data ?? []) as Earning[];
    if (rows.length === 0) { setEarnings(rows); setSettled({}); setHistoryError(false); return; }
    const calls = await supabase.from('cash_dispatches').select('id,media,media_at,stop_at,closed_at')
      .eq('listener_id', id).eq('state', 'closed').in('id', rows.map((r) => r.source));
    setEarnings(rows);
    setHistoryError(Boolean(calls.error));
    if (calls.data) setSettled(Object.fromEntries((calls.data as SettledCall[]).map((c) => [c.id, c])));
  }, [supabase, id, listener]);

  useEffect(() => {
    const update = () => { void load(); void loadEarnings(); };
    const channel = supabase.channel('cash-wallet-' + id)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cash_wallets', filter: 'user_id=eq.' + id }, update)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cash_requests', filter: 'user_id=eq.' + id }, update)
      .subscribe((state) => { if (state === 'SUBSCRIBED') update(); });
    update();
    return () => { void supabase.removeChannel(channel); };
  }, [supabase, id, load, loadEarnings]);

  async function refresh() {
    setRefreshing(true);
    await Promise.all([load(), loadEarnings()]).catch(() => undefined);
    setRefreshing(false);
  }

  async function submit() {
    if (busy) return;
    const value = parseTaka(amount);
    const acct = listener ? normalizeBanglaDigits(account.trim()) : null;
    if (value === null || value < (listener ? 10000 : 1) || value > 100000000) {
      setError(listener ? 'উত্তোলন কমপক্ষে ৳১০০ এবং সর্বোচ্চ ৳১০,০০,০০০।' : 'টাকার পরিমাণ সঠিকভাবে লিখুন।');
      return;
    }
    if (listener && !acct) { setError('অ্যাকাউন্ট নম্বর লিখুন।'); return; }
    const key = JSON.stringify([id, value, listener ? method : null, acct]);
    if (attempt.current?.key !== key) attempt.current = { key, id: randomId() };
    setError('');
    setBusy(true);
    setNotice('রিকোয়েস্ট পাঠানো হচ্ছে…');
    setChat(true);
    const { error: e } = await supabase.rpc('cash_request', {
      p_id: attempt.current.id, p_kind: listener ? 'withdrawal' : 'deposit', p_paisa: value,
      p_method: listener ? method : null, p_account: acct,
    });
    setBusy(false);
    if (e) {
      const message = e.message.includes('Insufficient') ? 'ব্যালেন্স যথেষ্ট নয়।' : 'রিকোয়েস্ট পাঠানো যায়নি। আবার চেষ্টা করুন।';
      setError(message);
      setNotice(message);
    } else {
      setNotice(listener ? 'রিকোয়েস্ট পাঠানো হয়েছে। উত্তোলনের টাকা ব্যালেন্স থেকে সংরক্ষণ করা হয়েছে।' : 'রিকোয়েস্ট অ্যাডমিনের চ্যাটে পাঠানো হয়েছে।');
      attempt.current = undefined;
      setAmount('');
      setAccount('');
      void load();
    }
  }

  const group = (status: string): Filter => status === 'rejected' ? 'rejected'
    : status === 'paid' || (status === 'approved' && !listener) ? 'done'
    : status === 'pending' || status === 'approved' ? 'waiting' : 'all';
  const statusLabel = (status: string) => listener && status === 'approved' ? 'অনুমোদিত · টাকা পাঠানো বাকি'
    : listener && status === 'paid' ? 'টাকা পাঠানো হয়েছে' : statuses[status] ?? status;
  const shown = requests?.filter((r) => filter === 'all' || group(r.status) === filter) ?? [];

  return (
    <Screen title="ওয়ালেট" subtitle="সব হিসাব টাকায় (৳)" onRefresh={() => void refresh()} refreshing={refreshing}>
      <Card dark>
        {!listener && <P light small bold>গেস্ট ওয়ালেট</P>}
        <P light bold>বর্তমান ব্যালেন্স</P>
        <Text style={{ color: colors.white, fontSize: 40, fontWeight: '800' }}>{balance === null ? '—' : taka(balance)}</Text>
        <P light small>{listener ? 'কথা বলে অর্জিত আপনার মোট উত্তোলনযোগ্য ব্যালেন্স' : 'সেশনের জন্য আপনার বর্তমান ব্যালেন্স'}</P>
      </Card>
      {loadError && <ListState state="error" title="ওয়ালেটের তথ্য লোড করা যায়নি" onRetry={() => void refresh()} />}

      {listener && <WithdrawRulesCard />}

      {!listener && payAuto.length > 0 && <PayAutoCard numbers={payAuto} onDone={() => void load()} />}
      {!listener && !payAutoKnown && <Card><P soft>লোড হচ্ছে…</P></Card>}
      {(listener || (payAutoKnown && payAuto.length === 0)) && <Card>
        <H2>{listener ? 'আয় উত্তোলন' : 'টাকা যোগ করুন'}</H2>
        <P soft small>রিকোয়েস্ট সরাসরি অ্যাডমিনের হেল্পলাইনে যাবে</P>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {(listener ? [100, 200, 500] : [50, 100, 200]).map((v) => (
            <Chip key={v} label={`${count(v)}৳`} active={amount === String(v)} onPress={() => setAmount(String(v))} />
          ))}
        </View>
        <Field label="পরিমাণ (টাকা)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder={listener ? '১০০' : '৫০'} />
        {listener && (
          <>
            <Banner tone="info" text={'রিকোয়েস্ট পাঠালে টাকা ব্যবহারযোগ্য ব্যালেন্স থেকে কেটে রাখা হবে। অ্যাডমিন বাতিল করলে ফেরত পাবেন।' + (remaining === null ? ''
              : remaining < 0 ? '\nবর্তমান ব্যালেন্স এই উত্তোলনের জন্য যথেষ্ট নয়।' : `\nরিকোয়েস্টের পর আনুমানিক ব্যবহারযোগ্য ব্যালেন্স ${taka(remaining)}`)} />
            <P bold>পেমেন্ট মাধ্যম</P>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {methods.map(([value, label]) => <Chip key={value} label={label} active={method === value} onPress={() => setMethod(value)} />)}
            </View>
            <Field label="অ্যাকাউন্ট নম্বর" value={account} onChangeText={setAccount} keyboardType="phone-pad" maxLength={20} placeholder="01XXXXXXXXX" />
          </>
        )}
        <Button label={listener ? 'উত্তোলনের রিকোয়েস্ট পাঠান' : 'অ্যাডমিনের সাথে পেমেন্ট চ্যাট খুলুন'} onPress={() => void submit()} busy={busy} />
        {error ? <Banner text={error} /> : null}
      </Card>}

      {listener && (
        <Card>
          <H2>সেশন আয়ের ইতিহাস</H2>
          {historyError && <ListState state="error" title="আয়ের তথ্য লোড করা যায়নি" onRetry={() => void loadEarnings()} />}
          {!historyError && earnings === null && <ListState state="loading" title="আয়ের ইতিহাস লোড হচ্ছে…" />}
          {earnings?.length === 0 && <ListState state="empty" title="এখনও কোনো সেশন আয় নেই" />}
          {earnings?.map((e) => {
            const call = settled[e.source];
            const seconds = connectedSeconds(call);
            return <Row key={e.id} left={call?.media === 'video' ? 'ভিডিও সেশন' : call?.media === 'audio' ? 'অডিও সেশন' : 'সেশন আয়'}
              sub={`${formatDate(e.created_at)} · ${seconds === null ? 'সময় পাওয়া যায়নি' : `${count(seconds)} সেকেন্ড`}`} right={taka(Number(e.paisa))} />;
          })}
        </Card>
      )}
      {listener && <ListenerEarnings earnings={earnings} sessions={settled} error={historyError} />}

      <Card>
        <H2>রিকোয়েস্টের অবস্থা</H2>
        <ChipRow scroll gap={6}>
          {filters.map(([value, label]) => <Chip key={value} label={label} active={filter === value} onPress={() => setFilter(value)} />)}
        </ChipRow>
        <P soft small>শুধু সর্বশেষ ৩০টি পর্যন্ত রিকোয়েস্ট দেখানো হয়।</P>
        {requestsError && <ListState state="error" title="অনুরোধ লোড করা যায়নি" onRetry={() => void refresh()} />}
        {requests === null ? (!requestsError && <ListState state="loading" title="অনুরোধ লোড হচ্ছে…" />)
          : requests.length === 0 ? <P soft>কোনো রিকোয়েস্ট নেই।</P>
          : shown.length === 0 ? <P soft>এই ফিল্টারে কোনো রিকোয়েস্ট নেই।</P>
          : shown.map((r) => (
            <Row key={r.id} left={taka(Number(r.paisa))} right={statusLabel(r.status)}
              sub={[formatDateTime(r.created_at), r.due_on ? `পরিশোধের দিন ${formatDate(r.due_on + 'T00:00:00Z')}` : '', r.ref ? `TrxID ${r.ref}` : '']
                .filter(Boolean).join('\n')} />
          ))}
      </Card>

      <Card>
        <H2>সাম্প্রতিক লেনদেন</H2>
        {ledger.length === 0 ? <P soft>কোনো লেনদেন নেই।</P> : ledger.map((e) => (
          <Row key={e.id} left={`${ledgerKinds[e.kind] ?? e.kind} · ${formatDate(e.created_at)}`} right={taka(e.paisa)} />
        ))}
        {!listener && <LinkText label="সেশন ও ওয়ালেটের বিস্তারিত ইতিহাস" onPress={() => nav.push({ name: 'history' })} />}
      </Card>

      <Modal visible={chat} animationType="slide" onRequestClose={() => setChat(false)}>
        <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top + 8, paddingBottom: insets.bottom + 8, paddingHorizontal: 12, gap: 8 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <H2>হেল্পলাইন</H2>
            <Pressable accessibilityRole="button" accessibilityLabel="চ্যাট বন্ধ করুন" onPress={() => setChat(false)} hitSlop={10}>
              <Text style={{ color: colors.brandDark, fontWeight: '700' }}>বন্ধ করুন</Text>
            </Pressable>
          </View>
          <SupportChat topic={listener ? 'withdrawal' : 'message'} notice={notice} />
        </View>
      </Modal>
    </Screen>
  );
}

