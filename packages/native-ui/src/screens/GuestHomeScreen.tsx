import { ListState } from '../ListState';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState, Image, Modal, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DAILY_FREE_SECONDS, canStartCall } from '@opurnota/shared-core';
import { useSignedIn } from '../auth';
import { count, dhakaToday, taka } from '../format';
import { useNav } from '../nav';
import { colors } from '../theme';
import { Button, Canopy, Card, Chip, ChipRow, Dock, H2, IconTile, P, Screen, SectionTitle, StatusPill, Tile } from '../ui';
import { FreeRing } from '../shell/FreeRing';
import { NoticeBoard } from './Announcements';
import { useCall } from '../call/CallProvider';
import { GuestCallButtons } from '../call/CallScreens';
import { useV3 } from '../v3';
import { useListenerExtras } from '../v3-screens';
import { isMissingRpc } from '../v3';
import { safetyApi } from '../safety/api';
import { PendingRatings } from '../safety/SafetyPanels';
import { ChatHomeCard, KnockButton } from '../chat/ChatScreens';
import { SlotTicker } from '../booking/SlotTicker';

type Listener = { id: string; nickname: string; avatar_url: string | null; is_busy: boolean; accepts_audio: boolean; accepts_video: boolean };
type Media = 'audio' | 'video';

/** Guest home: same data and rules as the live /home/a page, plus search and a low-balance hint. */
export function GuestHomeScreen({ callSlot }: { callSlot?: (rates: Partial<Record<Media, number>>, refresh: () => void) => React.ReactNode }) {
  const { supabase, profile, config } = useSignedIn();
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
    // Sandbox builds: the safety list leaves out Listeners in a block pair. Falls back to the live list.
    let { data, error } = config.environment !== 'production'
      ? await supabase.rpc('safety_online_listeners_by_media')
      : await supabase.rpc('online_listeners_by_media');
    if (error && isMissingRpc(error)) ({ data, error } = await supabase.rpc('online_listeners_by_media'));
    setListenerError(error ? 'শ্রোতার তালিকা লোড করা যায়নি।' : '');
    setListeners(Array.isArray(data) ? (data as Listener[]) : []);
    setListenerLoading(false);
  }, [supabase, config.environment]);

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

  const bookingOn = config.environment !== 'production';
  const [picked, setPicked] = useState<Listener | null>(null);

  return (
    <Screen deep title="অপূর্ণতা" subtitle={`স্বাগতম, ${profile.nickname || 'বন্ধু'}`} onRefresh={() => { setRefreshing(true); void refreshAll().finally(() => setRefreshing(false)); }} refreshing={refreshing}
      right={<View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Pressable accessibilityRole="button" accessibilityLabel="ওয়ালেট খুলুন" onPress={() => nav.setTab('wallet')} hitSlop={6}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.12)', borderWidth: 1, borderColor: 'rgba(242,201,107,0.55)', paddingLeft: 12, paddingRight: 4, paddingVertical: 4 }}>
          <Text style={{ color: colors.gold, fontWeight: '800', fontSize: 14 }}>{balance === null ? '৳…' : taka(balance)}</Text>
          <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: colors.gold, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: colors.canopy, fontWeight: '900', fontSize: 16, lineHeight: 18 }}>+</Text></View>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="নোটিশ বোর্ড" onPress={() => nav.push({ name: 'announcements' })} hitSlop={8}
          style={{ width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)' }}>
          <Text style={{ color: colors.white, fontSize: 16 }}>✦</Text>
        </Pressable>
      </View>}>
      <Canopy>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={{ flex: 1, gap: 6 }}>
            <Text style={{ color: colors.mintSoft, fontSize: 12, fontWeight: '700' }}>আজকের ফ্রি সময়</Text>
            <Text style={{ color: colors.white, fontSize: 26, fontWeight: '800' }}>{freeLeft === null ? '…' : `${count(freeLeft)} সেকেন্ড`}</Text>
            {walletError ? <P light small>{walletError}</P> : null}
            <Pressable accessibilityRole="button" accessibilityLabel="টাকা যোগ করুন" onPress={() => nav.setTab('wallet')} style={{ minHeight: 44, justifyContent: "center", alignSelf: 'flex-start', borderRadius: 999, backgroundColor: colors.gold, paddingHorizontal: 12, paddingVertical: 6 }}>
              <Text style={{ color: colors.canopy, fontWeight: '800', fontSize: 12 }}>+ টাকা যোগ করুন</Text>
            </Pressable>
          </View>
          <FreeRing secondsLeft={freeLeft} total={DAILY_FREE_SECONDS} />
        </View>
        {lowBalance ? (
          <View style={{ borderRadius: 14, backgroundColor: 'rgba(245,158,11,0.18)', padding: 10 }}>
            <Text style={{ color: '#FDE68A', fontSize: 12, fontWeight: '600' }}>ব্যালেন্স এক মিনিট সেশনের জন্য যথেষ্ট নয়। সেশন শুরু করতে টাকা যোগ করুন।</Text>
          </View>
        ) : null}
      </Canopy>

      <Dock>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <H2 light>কথা বলার সঙ্গী খুঁজুন</H2>
          <View style={{ borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.14)', paddingHorizontal: 10, paddingVertical: 4 }}>
            <Text style={{ color: colors.white, fontSize: 11, fontWeight: '700' }}>{listenerLoading ? '…' : `${count(listeners.length)} জন প্রস্তুত`}</Text>
          </View>
        </View>
        <P light small>{listenerLoading ? 'শ্রোতার তালিকা লোড হচ্ছে…' : listenerError ? 'শ্রোতার তথ্য পাওয়া যায়নি' : `প্রস্তুত শ্রোতা: ${count(listeners.length)} জন`}</P>
        {callSlot ? callSlot(rates, () => void refreshAll()) : <GuestCallButtons balancePaisa={balance} />}
        <P light small>{freeLeft !== null && freeLeft > 0 ? `প্রথম সংযুক্ত সেশনে আজ ${count(freeLeft)} সেকেন্ড ফ্রি, তারপর প্রতি শুরু হওয়া মিনিটে চার্জ।` : 'প্রতি শুরু হওয়া মিনিটে চার্জ।'}</P>
      </Dock>

      {bookingOn ? <SlotTicker /> : null}
      <NoticeBoard />
      <ChatHomeCard />
      {bookingOn ? <PendingRatings /> : null}

      <SectionTitle>শ্রোতার তালিকা</SectionTitle>
      <TextInput accessibilityLabel="শ্রোতা খুঁজুন" value={query} onChangeText={setQuery} placeholder="নাম দিয়ে খুঁজুন" placeholderTextColor={colors.muted}
        style={{ minHeight: 48, borderRadius: 16, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 14, color: colors.text, backgroundColor: colors.card }} />
      {extras.filterOn && categories.length > 0 ? (
        <ChipRow scroll gap={6}>
          <Chip label="সব বিষয়" active={!category} onPress={() => setCategory(null)} />
          {categories.map((c) => <Chip key={c.id} label={c.label_bn} active={category === c.id} onPress={() => setCategory(c.id)} />)}
        </ChipRow>
      ) : null}
      {listenerLoading ? <ListState state="loading" title="শ্রোতার তালিকা লোড হচ্ছে…" /> : listenerError ? <ListState state="error" title={listenerError} onRetry={() => void loadListeners()} /> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <P bold>{`এখন অনলাইন শ্রোতা (${count(shown.length)})`}</P>
        <P soft small>নির্দিষ্ট শ্রোতার জন্য বুকিং স্লট</P>
      </View>
      {shown.length === 0 ? <Card><P soft>এখন কোনো শ্রোতা অনলাইনে নেই।</P></Card> : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
          {shown.map((l) => {
            const onBreak = extras.onBreak.has(l.id);
            const tags = (extras.tags[l.id] ?? []).map((id) => catLabel[id] ?? id);
            return (
              <View key={l.id} style={{ width: 150, borderRadius: 22, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, padding: 12, gap: 8, alignItems: 'center' }}>
                <Pressable accessibilityRole="button" accessibilityLabel={`${l.nickname || 'Listener'} এর পরিচিতি`} onPress={() => setPicked(l)} style={{ alignItems: 'center', gap: 6 }}>
                  <Avatar listener={l} size={56} />
                  <Text style={{ color: colors.text, fontWeight: '800', fontSize: 14 }}>{l.nickname || 'Listener'}</Text>
                  <StatusPill label={onBreak ? 'বিরতিতে' : l.is_busy ? 'সেশনে ব্যস্ত' : 'ফ্রি'} tone={l.is_busy || onBreak ? 'amber' : 'green'} />
                  <Text style={{ color: colors.textSoft, fontSize: 11 }}>{[l.accepts_audio ? 'অডিও' : '', l.accepts_video ? 'ভিডিও' : '', ...tags].filter(Boolean).join(' · ')}</Text>
                </Pressable>
                <KnockButton userId={l.id} compact />
              </View>
            );
          })}
        </ScrollView>)}

      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <IconTile glyph="◔" size={34} />
          <View style={{ flex: 1 }}>
            <H2>দৈনিক ফ্রি সময়</H2>
            <P soft small>দিনে একবার, সর্বোচ্চ ৬০ সেকেন্ড</P>
          </View>
          <Text style={{ fontSize: 24, fontWeight: '800', color: colors.brand }}>{freeLeft === null ? '…' : `${count(freeLeft)}s`}</Text>
        </View>
        <View style={{ height: 8, borderRadius: 4, backgroundColor: colors.tealSoft, overflow: 'hidden' }}>
          <View style={{ height: 8, width: `${Math.min(100, ((freeUsed ?? 0) / DAILY_FREE_SECONDS) * 100)}%`, backgroundColor: colors.mint }} />
        </View>
        <P soft small>{freeLeft === 0 ? 'আজকের সুযোগ শেষ' : 'প্রথম সংযুক্ত সেশনের জন্য'}</P>
        <P soft small>প্রথম সংযুক্ত সেশন আগেই শেষ করলেও সেদিনের ফ্রি সুযোগ শেষ হবে। বাংলাদেশ সময় রাত ১২টায় নতুন সুযোগ পাবেন।</P>
      </Card>

      <SectionTitle>দ্রুত যান</SectionTitle>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        <Tile glyph="৳" label="টাকা যোগ করুন" sub="বিকাশ, নগদ ও অন্যান্য" onPress={() => nav.setTab('wallet')} />
        {bookingOn ? <Tile glyph="◷" label="সেশন বুকিং" sub="আগে থেকে সময় বুক করুন" onPress={() => nav.setTab('booking')} /> : null}
        <Tile glyph="↻" label="সেশন ও ওয়ালেটের ইতিহাস" onPress={() => nav.push({ name: 'history' })} />
        <Tile glyph="✉" label="লাইভ চ্যাট" sub="অ্যাডমিনের সাথে কথা বলুন" onPress={() => nav.setTab('support')} />
        <Tile glyph="⛨" label="নিরাপত্তা" sub="রিপোর্ট, ব্লক ও নির্দেশনা" onPress={() => nav.push({ name: 'safety' })} />
      </View>
      <P soft small>Opurnota © 2026</P>

      <ListenerSheet listener={picked} onClose={() => setPicked(null)} rates={rates} safetyOn={bookingOn}
        onReport={(l) => { setPicked(null); nav.push({ name: 'report-user', userId: l.id, nickname: l.nickname || 'শ্রোতা' }); }}
        onBreak={picked ? extras.onBreak.has(picked.id) : false}
        tags={picked ? (extras.tags[picked.id] ?? []).map((id) => catLabel[id] ?? id) : []} />
    </Screen>
  );
}

function Avatar({ listener, size }: { listener: Listener; size: number }) {
  if (listener.avatar_url) {
    return <Image source={{ uri: listener.avatar_url }} accessibilityIgnoresInvertColors style={{ width: size, height: size, borderRadius: size * 0.36, backgroundColor: colors.tealSoft }} />;
  }
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.36, backgroundColor: colors.brand, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: colors.white, fontWeight: '800', fontSize: size * 0.4 }}>{listener.nickname?.charAt(0) || 'L'}</Text>
    </View>
  );
}

/** Bottom sheet with a listener's public profile. Information only: sessions still start from the call dock. */
function ListenerSheet({ listener, onClose, rates, onBreak, tags, safetyOn, onReport }: {
  listener: Listener | null; onClose: () => void; rates: Partial<Record<Media, number>>; onBreak: boolean; tags: string[];
  safetyOn: boolean; onReport: (listener: Listener) => void;
}) {
  const insets = useSafeAreaInsets();
  const { supabase } = useSignedIn();
  const [rating, setRating] = useState<{ average: number | null; total: number } | null>(null);
  useEffect(() => {
    setRating(null);
    if (!safetyOn || !listener) return;
    let alive = true;
    safetyApi.listenerRating(supabase, listener.id).then((r) => { if (alive) setRating(r); }).catch(() => undefined);
    return () => { alive = false; };
  }, [safetyOn, listener, supabase]);
  return (
    <Modal visible={listener !== null} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable accessibilityRole="button" accessibilityLabel="বন্ধ করুন" onPress={onClose} style={{ flex: 1, backgroundColor: colors.scrim }} />
      {listener ? (
        <View style={{ backgroundColor: colors.card, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 20, paddingBottom: 20 + insets.bottom, gap: 12 }}>
          <View style={{ alignSelf: 'center', width: 44, height: 5, borderRadius: 3, backgroundColor: colors.border }} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <Avatar listener={listener} size={72} />
            <View style={{ flex: 1, gap: 6 }}>
              <Text style={{ color: colors.text, fontSize: 20, fontWeight: '800' }}>{listener.nickname || 'Listener'}</Text>
              <StatusPill label={onBreak ? 'বিরতিতে' : listener.is_busy ? 'সেশনে ব্যস্ত' : 'ফ্রি'} tone={listener.is_busy || onBreak ? 'amber' : 'green'} />
            </View>
          </View>
          {tags.length > 0 ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {tags.map((t) => <View key={t} style={{ borderRadius: 999, backgroundColor: colors.tealSoft, paddingHorizontal: 10, paddingVertical: 4 }}><Text style={{ color: colors.brandDark, fontSize: 12, fontWeight: '700' }}>{t}</Text></View>)}
            </View>
          ) : null}
          <View style={{ flexDirection: 'row', gap: 10 }}>
            {(['audio', 'video'] as const).map((m) => {
              const ok = m === 'audio' ? listener.accepts_audio : listener.accepts_video;
              const rate = rates[m];
              return (
                <View key={m} style={{ flex: 1, borderRadius: 16, padding: 12, backgroundColor: ok ? colors.tealSoft : colors.bg, opacity: ok ? 1 : 0.6, gap: 2 }}>
                  <P small bold>{m === 'audio' ? 'অডিও সেশন' : 'ভিডিও সেশন'}</P>
                  <P small>{ok ? (rate !== undefined ? `${taka(rate)}/মিনিট` : '—') : 'এখন চালু নেই'}</P>
                </View>
              );
            })}
          </View>
          {rating && rating.total > 0 && rating.average !== null
            ? <P small bold>{`★ ${rating.average.toFixed(1)} · ${count(rating.total)}টি রেটিং`}</P> : null}
          <P soft small>সাধারণ সেশন র‍্যান্ডম: হোমের অডিও বা ভিডিও বোতামে চাপলে যিনি আগে ধরবেন তাঁর সাথে কানেক্ট হবে। নির্দিষ্ট শ্রোতার সাথে কথা বলতে হলে তাঁর বুকিং স্লট নিন।</P>
          <KnockButton userId={listener.id} onDone={onClose} />
          {safetyOn ? <Button variant="outline" label="রিপোর্ট বা ব্লক করুন" onPress={() => onReport(listener)} /> : null}
          <Button variant="ghost" label="বন্ধ করুন" onPress={onClose} />
        </View>
      ) : null}
    </Modal>
  );
}

