import { ListState } from '../ListState';
import * as Location from 'expo-location';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, Pressable, Text, View } from 'react-native';
import { LIVE_CALL_TIMINGS } from '@opurnota/shared-core';
import { useSignedIn } from '../auth';
import { taka } from '../format';
import { useNav } from '../nav';
import { colors } from '../theme';
import { Banner, Button, Canopy, Card, Dock, H2, IconTile, P, Screen, SectionTitle, Tile } from '../ui';
import { NoticeBoard } from './Announcements';
import { ChatHomeCard, OnlinePeopleStrip } from '../chat/ChatScreens';
import { BreakCard, RewardsCard } from '../v3-screens';
import { RingReadinessCard } from '../call/RingReadinessCard';
import { ensureCallPermissions } from '../call/agora';
import { useCall } from '../call/CallProvider';

type Modes = { audio: boolean; video: boolean };

/**
 * Listener home, based on the live /home/b page.
 * Going online is only allowed when the app can actually answer calls (`canTakeCalls`, added with native
 * calling, now on by default). Incoming requests are handled by CallProvider on every tab.
 */
export function ListenerHomeScreen({ canTakeCalls = true, callSlot }: { canTakeCalls?: boolean; callSlot?: ReactNode }) {
  const { supabase, profile, config } = useSignedIn();
  const nav = useNav();
  const id = profile.id;
  const [balance, setBalance] = useState<number | null>(null);
  const [rates, setRates] = useState<{ audio: number; video: number } | null>(null);
  const [isOnline, setIsOnline] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [modes, setModes] = useState<Modes>({ audio: true, video: true });
  const [presenceFresh, setPresenceFresh] = useState(false);
  const joined = useRef(false);
  const [statusLoading, setStatusLoading] = useState(true);
  const [statusError, setStatusError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [locationShared, setLocationShared] = useState(false);
  const [locationBusy, setLocationBusy] = useState(false);
  const [locationMsg, setLocationMsg] = useState('');

  const loadWallet = useCallback(async () => {
    const { data, error } = await supabase.from('cash_wallets').select('balance_paisa').eq('user_id', id).maybeSingle();
    setBalance(error ? null : Number((data as { balance_paisa?: number } | null)?.balance_paisa ?? 0));
  }, [supabase, id]);

  const loadPresence = useCallback(async () => {
    setStatusLoading(true);
    const { data, error } = await supabase.from('presence').select('is_online, is_busy, accepts_audio, accepts_video').eq('user_id', id).maybeSingle();
    if (error) setStatusError('স্ট্যাটাস লোড করা যায়নি।');
    else if (data) {
      const row = data as { is_online: boolean; is_busy: boolean; accepts_audio: boolean; accepts_video: boolean };
      setStatusError('');
      setIsOnline(row.is_online);
      setIsBusy(row.is_busy);
      setModes({ audio: row.accepts_audio, video: row.accepts_video });
    } else setStatusError('Presence তথ্য পাওয়া যায়নি।');
    setStatusLoading(false);
  }, [supabase, id]);

  const loadRates = useCallback(async () => {
    const { data, error } = await supabase.from('cash_rates').select('media,listener_paisa');
    if (error || !data) return;
    const r = Object.fromEntries((data as { media: string; listener_paisa: number }[]).map((row) => [row.media, Number(row.listener_paisa)]));
    if (Number.isFinite(r.audio) && Number.isFinite(r.video)) setRates({ audio: r.audio as number, video: r.video as number });
  }, [supabase]);

  const refreshAll = useCallback(async () => { await Promise.all([loadWallet(), loadPresence(), loadRates()]); }, [loadWallet, loadPresence, loadRates]);

  useEffect(() => {
    void refreshAll();
    void supabase.from('listener_work_location').select('user_id').eq('user_id', id).maybeSingle()
      .then(({ data }) => setLocationShared(Boolean(data)));
    const channel = supabase.channel('own-call-presence-' + id).on('postgres_changes', {
      event: 'UPDATE', schema: 'public', table: 'presence', filter: 'user_id=eq.' + id,
    }, ({ new: row }) => {
      const r = row as { is_busy?: boolean; is_online?: boolean; accepts_audio?: boolean; accepts_video?: boolean };
      if (typeof r.is_busy === 'boolean') setIsBusy(r.is_busy);
      if (typeof r.is_online === 'boolean') setIsOnline(r.is_online);
      if (typeof r.accepts_audio === 'boolean' && typeof r.accepts_video === 'boolean') setModes({ audio: r.accepts_audio, video: r.accepts_video });
    }).subscribe((status) => {
      // Re-joined after the internet came back: reload so the screen shows the real status again.
      if (status === 'SUBSCRIBED' && joined.current) void refreshAll();
      if (status === 'SUBSCRIBED') joined.current = true;
    });
    return () => { void supabase.removeChannel(channel); };
  }, [supabase, id, refreshAll]);

  // Live parity: while online and the app is in the foreground, refresh last_seen every 25 s.
  useEffect(() => {
    if (!isOnline || !canTakeCalls) return;
    let active = true;
    let expiry: ReturnType<typeof setTimeout> | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const ping = async () => {
      if (AppState.currentState !== 'active') return;
      const { data, error } = await supabase.from('presence').update({ last_seen: new Date().toISOString() })
        .eq('user_id', id).eq('is_online', true).select('user_id').maybeSingle();
      if (!active) return;
      setPresenceFresh(!error && Boolean(data));
      // No internet: try again every 5 s, so the Listener is ready again soon after the net comes back.
      clearTimeout(retry);
      if (error) { retry = setTimeout(() => void ping(), 5_000); return; }
      clearTimeout(expiry);
      if (data) expiry = setTimeout(() => setPresenceFresh(false), 65_000);
    };
    void ping();
    const timer = setInterval(() => void ping(), LIVE_CALL_TIMINGS.listenerPresencePingMs);
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') void ping(); });
    return () => { active = false; clearTimeout(expiry); clearTimeout(retry); clearInterval(timer); sub.remove(); };
  }, [supabase, id, isOnline, canTakeCalls]);

  const { onSettled } = useCall();
  useEffect(() => onSettled(() => void refreshAll()), [onSettled, refreshAll]);

  async function toggle(media: 'audio' | 'video') {
    if (statusLoading || isBusy) return;
    const next: Modes = isOnline ? { ...modes, [media]: !modes[media] } : { audio: media === 'audio', video: media === 'video' };
    const nextOnline = next.audio || next.video;
    if (nextOnline && !canTakeCalls) {
      setStatusError('অ্যাপ থেকে সেশন গ্রহণের সুবিধা পরের আপডেটে আসছে। সেশন পেতে এখন ওয়েবসাইটে প্রস্তুত হন।');
      return;
    }
    // Ask for mic (and camera for video) now, so an incoming session can be accepted straight away.
    if (next[media] && !(await ensureCallPermissions(media))) {
      setStatusError(media === 'video' ? 'ভিডিও সেশন পেতে ক্যামেরা ও মাইকের অনুমতি দিন।' : 'সেশন পেতে মাইকের অনুমতি দিন।');
      return;
    }
    setStatusLoading(true);
    setStatusError('');
    const { data, error } = await supabase.from('presence').update({
      is_online: nextOnline, accepts_audio: next.audio, accepts_video: next.video, last_seen: new Date().toISOString(),
    }).eq('user_id', id).eq('is_busy', false).select('user_id').maybeSingle();
    if (error || !data) setStatusError('স্ট্যাটাস পরিবর্তন করা যায়নি।');
    else { setIsOnline(nextOnline); setModes(next); }
    setStatusLoading(false);
  }

  async function goOffline() {
    setStatusLoading(true);
    const { error } = await supabase.from('presence').update({ is_online: false, last_seen: new Date().toISOString() })
      .eq('user_id', id).eq('is_busy', false);
    if (error) setStatusError('স্ট্যাটাস পরিবর্তন করা যায়নি।');
    else setIsOnline(false);
    setStatusLoading(false);
  }

  async function shareLocation() {
    if (locationBusy) return;
    setLocationBusy(true);
    setLocationMsg('');
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') {
        setLocationMsg('লোকেশন অনুমতি পাওয়া যায়নি। অনুমতি ছাড়া অন্য ফিচার ব্যবহার করতে পারবেন।');
        return;
      }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low });
      // Rounded to 0.01° (about 1 km), exactly as the live web does. Only admins can read it.
      const { error } = await supabase.from('listener_work_location').upsert({
        user_id: id,
        latitude: Math.round(pos.coords.latitude * 100) / 100,
        longitude: Math.round(pos.coords.longitude * 100) / 100,
        shared_at: new Date().toISOString(),
      });
      if (error) throw error;
      setLocationShared(true);
      setLocationMsg('আনুমানিক লোকেশন সংরক্ষিত হয়েছে। শুধু অ্যাডমিন এটি দেখতে পারবেন।');
    } catch {
      setLocationMsg('লোকেশন পাওয়া যায়নি। আবার চেষ্টা করুন, অথবা এড়িয়ে যান।');
    } finally {
      setLocationBusy(false);
    }
  }

  const statusText = statusLoading ? 'অবস্থা দেখা হচ্ছে…'
    : isBusy ? 'সেশনে ব্যস্ত'
    : isOnline ? (canTakeCalls ? (presenceFresh ? 'প্রস্তুত আছেন — সেশনের অপেক্ষায়' : 'সংযোগ যাচাই হচ্ছে। সেশন পেতে অ্যাপটি খোলা রাখুন।') : 'প্রস্তুত (অন্য ডিভাইস বা ওয়েবসাইট থেকে)')
    : 'অপ্রস্তুত — এখন সেশন আসবে না';

  const bookingOn = config.environment !== 'production';
  const statusTone = isBusy ? '#FDE68A' : isOnline ? colors.mintSoft : '#E2E8F0';

  return (
    <Screen deep title="অপূর্ণতা" subtitle={`স্বাগতম, ${profile.nickname || 'বন্ধু'}`} onRefresh={() => { setRefreshing(true); void refreshAll().finally(() => setRefreshing(false)); }} refreshing={refreshing}
      right={<View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Pressable accessibilityRole="button" accessibilityLabel="ওয়ালেট খুলুন" onPress={() => nav.setTab('wallet')} hitSlop={6}
          style={{ borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.12)', borderWidth: 1, borderColor: 'rgba(242,201,107,0.55)', paddingHorizontal: 14, paddingVertical: 8 }}>
          <Text style={{ color: colors.gold, fontWeight: '800', fontSize: 14 }} numberOfLines={1}>{balance === null ? '৳…' : taka(balance)}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="নোটিশ বোর্ড" onPress={() => nav.push({ name: 'announcements' })} hitSlop={8}
          style={{ width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)' }}>
          <Text style={{ color: colors.white, fontSize: 16 }}>✦</Text>
        </Pressable>
      </View>}>
      <View style={{ borderRadius: 26, backgroundColor: colors.canopy, borderWidth: 1, borderColor: 'rgba(45,212,191,0.35)', padding: 18, overflow: 'hidden', gap: 10 }}>
        <View style={{ position: 'absolute', right: -40, top: -40, width: 150, height: 150, borderRadius: 75, backgroundColor: 'rgba(45,212,191,0.14)' }} />
        <View style={{ position: 'absolute', left: -36, bottom: -44, width: 140, height: 140, borderRadius: 70, backgroundColor: 'rgba(244,147,122,0.14)' }} />
        <Text style={{ color: colors.gold, fontSize: 22, fontWeight: '800' }}>{isBusy ? 'আপনি সেশনে আছেন' : isOnline ? 'আপনি অনলাইন' : 'আপনি অফলাইন'}</Text>
        <P light small>সেশন গ্রহণ করে কথা বলুন। সময় অনুযায়ী আয় জমবে।</P>
        {callSlot}
        <View style={{ borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.2)', paddingTop: 10, gap: 8 }}>
          <P light bold>শ্রোতার অবস্থা</P>
          <Text accessibilityRole="text" style={{ color: statusTone, fontWeight: '700' }}>● {statusText}</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {(['audio', 'video'] as const).map((m) => {
              const on = isOnline && modes[m];
              return (
                <Pressable key={m} accessibilityRole="switch" accessibilityLabel={m === "audio" ? "অডিও সেশন প্রস্তুতি" : "ভিডিও সেশন প্রস্তুতি"} accessibilityState={{ checked: on, disabled: statusLoading || isBusy }}
                  disabled={statusLoading || isBusy} onPress={() => void toggle(m)}
                  style={{ flex: 1, minHeight: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center', gap: 2, backgroundColor: on ? colors.mintSoft : 'rgba(255,255,255,0.12)', opacity: statusLoading || isBusy ? 0.5 : 1 }}>
                  <Text style={{ color: on ? colors.deep : colors.white, fontWeight: '800' }}>{m === 'audio' ? '♪ অডিও' : '▶ ভিডিও'}</Text>
                  <Text style={{ color: on ? colors.deep : colors.onDeep, fontSize: 11, fontWeight: '600' }}>{on ? 'প্রস্তুত' : 'অপ্রস্তুত'}</Text>
                </Pressable>
              );
            })}
          </View>
          {isOnline && !canTakeCalls && !isBusy && <Button variant="light" label="সব জায়গা থেকে অপ্রস্তুত হন" onPress={() => void goOffline()} />}
          {statusLoading ? <ListState state="loading" title="প্রস্তুতির অবস্থা দেখা হচ্ছে…" /> : statusError ? <><Banner text={statusError} /><ListState state="error" title="প্রস্তুতির অবস্থা আবার দেখুন" onRetry={() => void loadPresence()} /></> : null}
        </View>
      </View>

      <OnlinePeopleStrip title="অনলাইন গেস্ট" />
      <ChatHomeCard />
      <RingReadinessCard />
      <BreakCard />

      <RewardsCard />

      <NoticeBoard />

      <Card>
        <H2>কাজের এলাকা (ঐচ্ছিক)</H2>
        <P soft small>কাজের এলাকা অ্যাডমিনকে জানাতে আনুমানিক লোকেশন শেয়ার করতে পারেন। এটি প্রায় ১ কিমি পর্যন্ত গোল করা হবে এবং শুধু অ্যাডমিন দেখবেন। অনুমতি ঐচ্ছিক; না দিলেও সব ফিচার ব্যবহার করতে পারবেন।</P>
        <Button variant="ghost" busy={locationBusy} label={locationShared ? 'লোকেশন আবার শেয়ার করুন' : 'আনুমানিক লোকেশন শেয়ার করুন'} onPress={() => void shareLocation()} />
        {locationMsg ? <P small>{locationMsg}</P> : null}
      </Card>
    </Screen>
  );
}

