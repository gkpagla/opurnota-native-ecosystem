import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState, Pressable, Text, TextInput, View } from 'react-native';
import { DAILY_FREE_SECONDS, canStartCall } from '@opurnota/shared-core';
import { useSignedIn } from '../auth';
import { count, dhakaToday, taka } from '../format';
import { useNav } from '../nav';
import { colors } from '../theme';
import { Banner, Button, Card, Chip, H2, P, Screen } from '../ui';
import { NoticeBoard } from './Announcements';
import { useCall } from '../call/CallProvider';
import { GuestCallButtons } from '../call/CallScreens';
import { useV3 } from '../v3';
import { useListenerExtras } from '../v3-screens';

type Listener = { id: string; nickname: string; avatar_url: string | null; is_busy: boolean; accepts_audio: boolean; accepts_video: boolean };
type Media = 'audio' | 'video';

/** Guest home: same data and rules as the live /home/a page, plus search and a low-balance hint. */
export function GuestHomeScreen({ callSlot }: { callSlot?: (rates: Partial<Record<Media, number>>, refresh: () => void) => React.ReactNode }) {
  const { supabase, profile, signOut } = useSignedIn();
  const nav = useNav();
  const [balance, setBalance] = useState<number | null>(null);
  const [walletError, setWalletError] = useState('');
  const [freeUsed, setFreeUsed] = useState<number | null>(null);
  const [listeners, setListeners] = useState<Listener[]>([]);
  const [listenerLoading, setListenerLoading] = useState(true);
  const [listenerError, setListenerError] = useState('');
  const [rates, setRates] = useState<Partial<Record<Media, number>>>({});
  const [query, setQuery] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const loadWallet = useCallback(async () => {
    const { data, error } = await supabase.from('cash_wallets').select('balance_paisa').eq('user_id', profile.id).maybeSingle();
    if (error) setWalletError('টাকা ব্যালেন্স লোড করা যায়নি।');
    else { setWalletError(''); setBalance(Number((data as { balance_paisa?: number } | null)?.balance_paisa ?? 0)); }
  }, [supabase, profile.id]);

  const loadFree = useCallback(async () => {
    const { data, error } = await supabase.from('daily_free_usage').select('used_seconds')
      .eq('user_id', profile.id).eq('usage_date', dhakaToday()).maybeSingle();
    if (!error) setFreeUsed(Number((data as { used_seconds?: number } | null)?.used_seconds ?? 0));
  }, [supabase, profile.id]);

  const loadListeners = useCallback(async () => {
    setListenerLoading(true);
    const { data, error } = await supabase.rpc('online_listeners_by_media');
    setListenerError(error ? 'শ্রোতার তালিকা লোড করা যায়নি।' : '');
    setListeners(Array.isArray(data) ? (data as Listener[]) : []);
    setListenerLoading(false);
  }, [supabase]);

  const loadRates = useCallback(async () => {
    const { data } = await supabase.from('cash_rates').select('media,customer_paisa');
    if (data) setRates(Object.fromEntries((data as { media: Media; customer_paisa: number }[]).map((r) => [r.media, Number(r.customer_paisa)])));
  }, [supabase]);

  const refreshAll = useCallback(async () => {
    await Promise.all([loadWallet(), loadFree(), loadListeners(), loadRates()]);
  }, [loadWallet, loadFree, loadListeners, loadRates]);

  useEffect(() => {
    void refreshAll();
    const timer = setInterval(() => { void loadListeners(); void loadFree(); }, 15000);
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') void loadListeners(); });
    const channel = supabase.channel('cash-rates-home').on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'cash_rates' }, () => void loadRates()).subscribe();
    return () => { clearInterval(timer); sub.remove(); void supabase.removeChannel(channel); };
  }, [supabase, refreshAll, loadListeners, loadFree, loadRates]);

  const { onSettled } = useCall();
  useEffect(() => onSettled(() => void refreshAll()), [onSettled, refreshAll]);

  const freeLeft = freeUsed === null ? null : Math.max(0, DAILY_FREE_SECONDS - freeUsed);
  const { categories } = useV3();
  const [category, setCategory] = useState<string | null>(null);
  const extras = useListenerExtras(listeners.map((l) => l.id));
  const catLabel = useMemo(() => Object.fromEntries(categories.map((c) => [c.id, c.label_bn])), [categories]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return listeners.filter((l) => (!q || (l.nickname ?? '').toLowerCase().includes(q))
      && (!category || (extras.tags[l.id] ?? []).includes(category)));
  }, [listeners, query, category, extras.tags]);
  const lowBalance = balance !== null && rates.audio !== undefined && freeLeft !== null && !canStartCall(freeLeft, balance, rates.audio);

  return (
    <Screen title="অপূর্নতা" subtitle={`স্বাগতম, ${profile.nickname || 'বন্ধু'}`} onRefresh={() => { setRefreshing(true); void refreshAll().finally(() => setRefreshing(false)); }} refreshing={refreshing}
      right={<Pressable accessibilityRole="button" onPress={() => void signOut()} hitSlop={8}><Text style={{ color: colors.muted }}>বের হন</Text></Pressable>}>
      <NoticeBoard />

      <Card dark>
        <H2 light>কথা বলার সঙ্গী খুঁজুন</H2>
        <P light small>{listenerLoading ? 'শ্রোতার তালিকা লোড হচ্ছে…' : listenerError ? 'শ্রোতার তথ্য পাওয়া যায়নি' : `প্রস্তুত শ্রোতা: ${count(listeners.length)} জন`}</P>
        {callSlot ? callSlot(rates, () => void refreshAll()) : <GuestCallButtons balancePaisa={balance} />}
        <P light small>{freeLeft !== null && freeLeft > 0 ? `প্রথম সংযুক্ত সেশনে আজ ${count(freeLeft)} সেকেন্ড ফ্রি, তারপর প্রতি শুরু হওয়া মিনিটে চার্জ।` : 'প্রতি শুরু হওয়া মিনিটে চার্জ।'}</P>
      </Card>

      <Card>
        <H2>শ্রোতার তালিকা</H2>
        <TextInput accessibilityLabel="শ্রোতা খুঁজুন" value={query} onChangeText={setQuery} placeholder="নাম দিয়ে খুঁজুন" placeholderTextColor={colors.muted}
          style={{ minHeight: 44, borderRadius: 12, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 12, color: colors.text, backgroundColor: colors.input }} />
        {extras.filterOn && categories.length > 0 ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            <Chip label="সব বিষয়" active={!category} onPress={() => setCategory(null)} />
            {categories.map((c) => <Chip key={c.id} label={c.label_bn} active={category === c.id} onPress={() => setCategory(c.id)} />)}
          </View>
        ) : null}
        {listenerError ? <Banner text={listenerError} /> : null}
        {(['audio', 'video'] as const).map((m) => {
          const online = shown.filter((l) => (m === 'audio' ? l.accepts_audio : l.accepts_video));
          const free = online.filter((l) => !l.is_busy).length;
          return (
            <View key={m} style={{ gap: 6, marginTop: 6 }}>
              <P bold>{m === 'audio' ? 'প্রস্তুত অডিও শ্রোতা' : 'প্রস্তুত ভিডিও শ্রোতা'}</P>
              <P soft small>{`${count(online.length)} জন প্রস্তুত · ${count(free)} জন ফ্রি`}</P>
              {online.length === 0 && <P soft>এখন কোনো শ্রোতা উপলভ্য নেই।</P>}
              {online.map((l) => (
                <View key={l.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 14, padding: 10 }}>
                  <View style={{ width: 42, height: 42, borderRadius: 14, backgroundColor: '#14B8A6', alignItems: 'center', justifyContent: 'center' }}>
                    <Text style={{ color: colors.white, fontWeight: '800' }}>{l.nickname?.charAt(0) || 'L'}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: colors.text, fontWeight: '700' }}>{l.nickname || 'Listener'}</Text>
                    <Text style={{ color: l.is_busy || extras.onBreak.has(l.id) ? colors.amber : colors.green, fontSize: 12 }}>● {extras.onBreak.has(l.id) ? 'বিরতিতে' : l.is_busy ? 'সেশনে ব্যস্ত' : 'ফ্রি'}</Text>
                    {(extras.tags[l.id] ?? []).length > 0 ? <Text style={{ color: colors.textSoft, fontSize: 11 }}>{(extras.tags[l.id] ?? []).map((id) => catLabel[id] ?? id).join(' · ')}</Text> : null}
                  </View>
                </View>
              ))}
            </View>
          );
        })}
      </Card>

      <Pressable accessibilityRole="button" onPress={() => nav.setTab('wallet')}>
        <Card dark>
          <P light bold>বর্তমান ব্যালেন্স</P>
          <Text style={{ color: colors.white, fontSize: 34, fontWeight: '800' }}>{balance === null ? '…' : taka(balance)}</Text>
          {walletError ? <P light small>{walletError}</P> : null}
          {lowBalance ? <P light small>ব্যালেন্স এক মিনিট সেশনের জন্য যথেষ্ট নয়। সেশন শুরু করতে টাকা যোগ করুন।</P> : null}
        </Card>
      </Pressable>

      <Card>
        <H2>দৈনিক ফ্রি সময়</H2>
        <P soft small>দিনে একবার, সর্বোচ্চ ৬০ সেকেন্ড</P>
        <Text style={{ fontSize: 30, fontWeight: '800', color: colors.brand }}>{freeLeft === null ? '…' : `${count(freeLeft)}s`}</Text>
        <View style={{ height: 8, borderRadius: 4, backgroundColor: colors.tealSoft, overflow: 'hidden' }}>
          <View style={{ height: 8, width: `${Math.min(100, ((freeUsed ?? 0) / DAILY_FREE_SECONDS) * 100)}%`, backgroundColor: colors.mint }} />
        </View>
        <P soft small>{freeLeft === 0 ? 'আজকের সুযোগ শেষ' : 'প্রথম সংযুক্ত সেশনের জন্য'}</P>
        <P soft small>প্রথম সংযুক্ত সেশন আগেই শেষ করলেও সেদিনের ফ্রি সুযোগ শেষ হবে। বাংলাদেশ সময় রাত ১২টায় নতুন সুযোগ পাবেন।</P>
      </Card>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {[
          ['টাকা যোগ করুন', () => nav.setTab('wallet')],
          ['লাইভ চ্যাট', () => nav.setTab('support')],
          ['সেশন ও ওয়ালেটের ইতিহাস', () => nav.push({ name: 'history' })],
          ['নিরাপত্তা', () => nav.push({ name: 'safety' })],
        ].map(([label, onPress]) => (
          <Button key={label as string} variant="ghost" label={label as string} onPress={onPress as () => void} style={{ flexBasis: '47%', flexGrow: 1 }} />
        ))}
      </View>
      <P soft small>Opurnota © 2026</P>
    </Screen>
  );
}
