import { StoryRoom } from '../StoryRoom';
import { HomeDownloadButton, HomeSupportCard, HomeUpdateButton } from '../app-update';
import { UpcomingBookingCard } from '../booking/UpcomingBookingCard';
import { BellIcon } from '../icons';
import { autoShareLocation } from '../auto-location';
import { ListState } from '../ListState';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, AppState, Image, Modal, Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DAILY_FREE_SECONDS, canStartCall } from '@opurnota/shared-core';
import { useSignedIn } from '../auth';
import { count, dhakaToday, taka } from '../format';
import { useNav } from '../nav';
import { colors } from '../theme';
import { Button, Card, HeaderIcon, Chip, ChipRow, H2, P, Screen, StatusPill } from '../ui';
import { NoticeBoard } from './Announcements';
import { useGuestFreeOffer } from '../guest-free-offer';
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
  useEffect(() => { void autoShareLocation(supabase, profile.id); }, [supabase, profile.id]);
  const [balance, setBalance] = useState<number | null>(null);
  const [walletError, setWalletError] = useState('');
  const [freeUsed, setFreeUsed] = useState<number | null>(null);
  const [listeners, setListeners] = useState<Listener[]>([]);
  const [listenerLoading, setListenerLoading] = useState(true);
  const [listenerError, setListenerError] = useState('');
  const [rates, setRates] = useState<Partial<Record<Media, number>>>({});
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
    let { data, error } = await supabase.rpc('safety_online_listeners_by_media');
    if (error && isMissingRpc(error)) ({ data, error } = await supabase.rpc('online_listeners_by_media'));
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

  const { onSettled, startCall, state: callState, rates: callRates } = useCall();
  useEffect(() => onSettled(() => void refreshAll()), [onSettled, refreshAll]);

  const freeLeft = freeUsed === null ? null : Math.max(0, DAILY_FREE_SECONDS - freeUsed);
  const { categories } = useV3();
  const [category, setCategory] = useState<string | null>(null);
  const extras = useListenerExtras(listeners.map((l) => l.id));
  const catLabel = useMemo(() => Object.fromEntries(categories.map((c) => [c.id, c.label_bn])), [categories]);
  const shown = useMemo(() => {
    return listeners.filter((l) => (!category || (extras.tags[l.id] ?? []).includes(category)));
  }, [listeners, category, extras.tags]);
  const isFree = useGuestFreeOffer();
  const hasFreeOffer = isFree('audio') || isFree('video');
  const lowBalance = !hasFreeOffer && balance !== null && rates.audio !== undefined && freeLeft !== null && !canStartCall(freeLeft, balance, rates.audio);

  const bookingOn = true;
  const cardW = Math.max(104, Math.floor((useWindowDimensions().width - 32 - 20) / 3));
  const [picked, setPicked] = useState<Listener | null>(null);

  return (
    <Screen deep title="অপূর্ণতা" subtitle={`${profile.nickname || 'বন্ধু'} • গেস্ট`} onRefresh={() => { setRefreshing(true); void refreshAll().finally(() => setRefreshing(false)); }} refreshing={refreshing}
      right={<View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Pressable accessibilityRole="button" accessibilityLabel="ওয়ালেট খুলুন" onPress={() => nav.setTab('wallet')} hitSlop={6}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.12)', borderWidth: 1.5, borderColor: 'rgba(242,201,107,0.6)', paddingLeft: 12, paddingRight: 4, paddingVertical: 4 }}>
          <Text maxFontSizeMultiplier={1.1} numberOfLines={1} style={{ color: colors.gold, fontWeight: '800', fontSize: 14 }}>{balance === null ? '৳…' : taka(balance)}</Text>
          <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: colors.gold, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: colors.canopy, fontWeight: '900', fontSize: 16, lineHeight: 18 }}>+</Text></View>
        </Pressable>
        <HeaderIcon glyph={<BellIcon color={colors.white} />} label="নোটিশ বোর্ড" onPress={() => nav.push({ name: 'announcements' })} />
      </View>}>
      <HomeUpdateButton role="a" callBusy={callState.busy || callState.active || Boolean(callState.incoming)} />
      <HomeDownloadButton role="a" />
      <HomeSupportCard />
      <StoryRoom onPaid={loadWallet} />
      <View style={{ borderRadius: 20, backgroundColor: colors.canopy, borderWidth: 1, borderColor: 'rgba(45,212,191,0.35)', padding: 8, overflow: 'hidden', gap: 8 }}>
        <View style={{ position: 'absolute', right: -40, top: -40, width: 150, height: 150, borderRadius: 75, backgroundColor: 'rgba(45,212,191,0.14)' }} />
        <View style={{ position: 'absolute', left: -36, bottom: -44, width: 140, height: 140, borderRadius: 70, backgroundColor: 'rgba(244,147,122,0.14)' }} />
        <View style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 999, backgroundColor: 'rgba(11,25,38,0.65)', borderWidth: 1, borderColor: 'rgba(45,212,191,0.35)', paddingHorizontal: 5, paddingVertical: 4 }}>
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.mint }} />
          <Text style={{ color: colors.mint, flexShrink: 1, fontSize: 11, fontWeight: '600' }}>{listenerLoading ? 'শ্রোতার তালিকা লোড হচ্ছে…' : `${count(listeners.length)} জন শ্রোতা এখন অনলাইন`}</Text>
        </View>
        <Text style={{ color: colors.gold, fontSize: 18, fontWeight: '800' }}>এখনই মন খুলে কথা বলুন</Text>
        <Text style={{ color: 'rgba(248,250,252,0.85)', fontSize: 13, lineHeight: 19 }}>সম্পূর্ণ নিরাপদ ও গোপনীয় পরিবেশে আপনার মনের কথা শেয়ার করুন। যিনি আগে রিং ধরবেন তাঁর সাথেই সংযুক্ত হবেন।</Text>
        {callSlot ? callSlot(rates, () => void refreshAll()) : <GuestCallButtons balancePaisa={balance} online={listenerLoading ? null : { audio: listeners.filter((l) => l.accepts_audio).length, video: listeners.filter((l) => l.accepts_video).length }} />}
        <Text style={{ color: colors.onDeep, fontSize: 12 }}>{hasFreeOffer ? 'ফ্রি অফারের সেশন শুরু করতে ব্যালান্সে টাকা লাগবে না।' : freeLeft !== null && freeLeft > 0 ? `প্রথম সংযুক্ত সেশনে আজ ${count(freeLeft)} সেকেন্ড ফ্রি, তারপর প্রতি শুরু হওয়া মিনিটে চার্জ।` : 'প্রতি শুরু হওয়া মিনিটে চার্জ।'}</Text>
        {lowBalance ? <Text style={{ color: '#FDE68A', fontSize: 12, fontWeight: '600' }}>ব্যালেন্স এক মিনিটের জন্য যথেষ্ট নয়। টাকা যোগ করুন।</Text> : null}
        {walletError ? <Text style={{ color: '#FDE68A', fontSize: 12 }}>{walletError}</Text> : null}
      </View>

      {bookingOn ? <UpcomingBookingCard /> : null}
      {bookingOn ? <SlotTicker /> : null}

      {extras.filterOn && categories.length > 0 ? (
        <ChipRow scroll gap={6}>
          <Chip label="সব বিষয়" active={!category} onPress={() => setCategory(null)} />
          {categories.map((c) => <Chip key={c.id} label={c.label_bn} active={category === c.id} onPress={() => setCategory(c.id)} />)}
        </ChipRow>
      ) : null}
      {listenerLoading ? <ListState state="loading" title="শ্রোতার তালিকা লোড হচ্ছে…" /> : listenerError ? <ListState state="error" title={listenerError} onRetry={() => void loadListeners()} /> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={{ color: colors.text, fontSize: 19, fontWeight: '800' }}>এখন অনলাইন শ্রোতা</Text>
      </View>
      {shown.length === 0 ? (listenerLoading || listenerError ? null : <Card><P soft>এখন কোনো শ্রোতা অনলাইনে নেই।</P></Card>) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
          {shown.map((l, i) => {
            const onBreak = extras.onBreak.has(l.id);
            const ring = [colors.mint, colors.coral, colors.gold][i % 3]!;
            const media = [l.accepts_audio ? 'অডিও' : '', l.accepts_video ? 'ভিডিও' : ''].filter(Boolean).join(' + ');
            const directOptions = (['audio', 'video'] as const).flatMap(media => {
              const rate = callRates[media];
              const accepts = media === 'audio' ? l.accepts_audio : l.accepts_video;
              if (!accepts || !rate) return [];
              const label = media === 'audio' ? 'অডিও সেশন' : 'ভিডিও সেশন';
              const free = isFree(media);
              return [{
                text: free ? label + ' · ফ্রি' : label,
                onPress: () => Alert.alert(label, free ? 'ফ্রি · ব্যালান্সে টাকা লাগবে না।' : `নিয়মিত ফি ${taka(rate)}/মিনিট`, [
                  { text: 'বাতিল', style: 'cancel' },
                  { text: 'সেশন শুরু করুন', onPress: () => void startCall(media, l.id, free) },
                ]),
              }];
            });
            return (
              <View key={l.id} style={{ width: cardW, borderRadius: 22, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, paddingVertical: 14, paddingHorizontal: 8, gap: 6, alignItems: 'center' }}>
                <Pressable accessibilityRole="button" accessibilityLabel={`${l.nickname || 'Listener'} এর পরিচিতি`} onPress={() => setPicked(l)} style={{ alignItems: 'center', gap: 6 }}>
                  <View style={{ width: 64, height: 64, borderRadius: 32, borderWidth: 2.5, borderColor: ring, alignItems: 'center', justifyContent: 'center' }}>
                    <View style={{ width: 54, height: 54, borderRadius: 27, backgroundColor: colors.deep, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
                      {l.avatar_url ? <Image source={{ uri: l.avatar_url }} accessibilityIgnoresInvertColors style={{ width: 54, height: 54 }} />
                        : <Text style={{ color: ring, fontWeight: '800', fontSize: 22 }}>{l.nickname?.charAt(0) || 'L'}</Text>}
                    </View>
                    <View style={{ position: 'absolute', right: 0, bottom: 2, width: 14, height: 14, borderRadius: 7, backgroundColor: l.is_busy || onBreak ? colors.amber : colors.mint, borderWidth: 2, borderColor: colors.card }} />
                  </View>
                  <Text numberOfLines={1} style={{ color: colors.text, fontWeight: '800', fontSize: 15 }}>{l.nickname || 'Listener'}</Text>
                  <Text numberOfLines={1} style={{ color: colors.textSoft, fontSize: 11.5 }}>{onBreak ? 'বিরতিতে' : l.is_busy ? 'সেশনে ব্যস্ত' : media}</Text>
                </Pressable>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <KnockButton userId={l.id} compact />
                  {directOptions.length > 0 && !l.is_busy && !onBreak ? (
                    <Pressable accessibilityRole="button" accessibilityLabel="সেশন শুরু করুন" disabled={callState.busy}
                      onPress={() => {
                        if (directOptions.length === 1) directOptions[0]?.onPress();
                        else Alert.alert('সেশনের ধরন বেছে নিন', undefined, [
                          { text: 'বাতিল', style: 'cancel' }, ...directOptions,
                        ]);
                      }}
                      style={{ minWidth: 40, minHeight: 40, alignItems: 'center', justifyContent: 'center', opacity: callState.busy ? 0.5 : 1 }}>
                      <Text style={{ color: colors.mint, fontSize: 20 }}>✆</Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>
            );
          })}
        </ScrollView>)}

      <ChatHomeCard />
      {bookingOn ? <PendingRatings /> : null}
      <NoticeBoard />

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

