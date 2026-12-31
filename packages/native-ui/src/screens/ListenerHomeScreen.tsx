import { StoryRoom } from '../StoryRoom';
import { HomeSupportCard, HomeUpdateButton } from '../app-update';
import { UpcomingBookingCard } from '../booking/UpcomingBookingCard';
import { BellIcon, CheckCircleIcon, MicIcon, PowerIcon, VideoIcon } from '../icons';
import { ListState } from '../ListState';
import * as Location from 'expo-location';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Alert, AppState, Pressable, Text, View } from 'react-native';
import { LIVE_CALL_TIMINGS } from '@opurnota/shared-core';
import { useSignedIn } from '../auth';
import { taka } from '../format';
import { useNav } from '../nav';
import { colors } from '../theme';
import { Banner, Button, Card, H2, HeaderIcon, P, Screen } from '../ui';
import { getBookingAdapter } from '../booking/adapter';
import { clock } from '../booking/common';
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
/** Last status the server told us. Home is re-created when another page opens; without this it would flash "offline" until reloaded. */
const presenceCache: { value: { online: boolean; busy: boolean; modes: Modes } | null } = { value: null };

export function ListenerHomeScreen({ canTakeCalls = true, callSlot }: { canTakeCalls?: boolean; callSlot?: ReactNode }) {
  const { supabase, profile, config } = useSignedIn();
  const nav = useNav();
  const id = profile.id;
  const [balance, setBalance] = useState<number | null>(null);
  const [rates, setRates] = useState<{ audio: number; video: number } | null>(null);
  const [isOnline, setIsOnline] = useState(presenceCache.value?.online ?? false);
  const [isBusy, setIsBusy] = useState(presenceCache.value?.busy ?? false);
  const [modes, setModes] = useState<Modes>(presenceCache.value?.modes ?? { audio: true, video: true });
  const modesRef = useRef(modes);
  modesRef.current = modes;
  const [presenceFresh, setPresenceFresh] = useState(false);
  const [onBreak, setOnBreak] = useState(false);
  const [nextBooking, setNextBooking] = useState<{ startsAt: number; endsAt: number; media: string } | null>(null);
  const joined = useRef(false);
  // Time of the last own toggle: older realtime echoes arriving after it must not flip the switch back.
  const lastToggleAt = useRef(0);
  const [statusLoading, setStatusLoading] = useState(true);
  const [statusError, setStatusError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [locationShared, setLocationShared] = useState(false);
  const [fsSelected, setFsSelected] = useState(false);
  const [fsEnabled, setFsEnabled] = useState(false);
  const [fsShowAll, setFsShowAll] = useState(false);
  const [fsBusy, setFsBusy] = useState(false);
  const [fsOffers, setFsOffers] = useState<{ id: string; name: string; seconds: number; listener_paisa: number }[]>([]);
  // Full Friendly Session selection: read now, on pull-to-refresh, when the app returns to the front and every 45 s. A failed read keeps the last value.
  const loadFs = useCallback(async () => {
    const { data, error } = await supabase.rpc('fs_my_state');
    const row = data as { selected?: boolean; enabled?: boolean } | null;
    if (!error && row && typeof row.selected === 'boolean') { setFsSelected(row.selected); setFsEnabled(Boolean(row.enabled)); }
    const offers = await supabase.rpc('fs_sessions_listener');
    if (!offers.error && Array.isArray(offers.data)) setFsOffers(offers.data as typeof fsOffers);
  }, [supabase]);
  // Friendly is its own switch: it never changes the audio / video switches. "Online" = audio OR video OR Friendly, so turning
  // Friendly ON from offline makes her online for Friendly only (both accepts flags off), and OFF with audio+video off makes her offline.
  const setFs = useCallback(async (on: boolean) => {
    setFsBusy(true);
    const { data, error } = await supabase.rpc('fs_set_enabled', { p_on: on });
    if (error) { setFsBusy(false); Alert.alert('Full Friendly Session', 'পরিবর্তন হয়নি। আবার চেষ্টা করুন।'); return; }
    const enabled = data === true;
    const wantOnline = enabled || modes.audio || modes.video;
    if (wantOnline !== isOnline) {
      const patch: Record<string, unknown> = { is_online: wantOnline, last_seen: new Date().toISOString() };
      if (wantOnline && !isOnline) { patch.accepts_audio = false; patch.accepts_video = false; }
      const upd = await supabase.from('presence').update(patch).eq('user_id', id).eq('is_busy', false).select('user_id').maybeSingle();
      if (upd.error || !upd.data) {
        // Keep switch and status in step: undo the switch if the status could not follow.
        await supabase.rpc('fs_set_enabled', { p_on: !enabled });
        setFsBusy(false);
        Alert.alert('Full Friendly Session', 'স্ট্যাটাস পরিবর্তন করা যায়নি। আবার চেষ্টা করুন।');
        return;
      }
      setIsOnline(wantOnline);
      if (wantOnline && !isOnline) setModes({ audio: false, video: false });
    }
    setFsBusy(false);
    setFsEnabled(enabled);
  }, [supabase, id, isOnline, modes.audio, modes.video]);
  const toggleFs = useCallback(async () => {
    if (fsBusy || isBusy) return;
    if (fsEnabled) { void setFs(false); return; }
    if (!canTakeCalls) { setStatusError('অ্যাপ থেকে সেশন গ্রহণের সুবিধা পরের আপডেটে আসছে। সেশন পেতে এখন ওয়েবসাইটে প্রস্তুত হন।'); return; }
    if (!(await ensureCallPermissions('video'))) { setStatusError('ফ্রেন্ডলি সেশন পেতে ক্যামেরা ও মাইকের অনুমতি দিন।'); return; }
    let body = '১. এটি ফুল ফ্রেন্ডলি ভিডিও সেশন।\n২. গেস্ট যেন পুরোপুরি সন্তুষ্ট হন, সেভাবে আন্তরিক থাকতে হবে।\n৩. না বুঝে অন করবেন না। দরকার হলে আগে লাইভ চ্যাট বা হোয়াটসঅ্যাপে জেনে নিন।\n৪. গেস্ট রিপোর্ট করলে যাচাই করার পর আপনার টাকা ফেরত নেওয়া হতে পারে।';
    try {
      const t = await supabase.rpc('fs_terms');
      const txt = (t.data as { listener?: string | null } | null)?.listener;
      if (!t.error && txt) body = txt;
    } catch { /* default text */ }
    Alert.alert('ফুল ফ্রেন্ডলি ভিডিও সেশন', body,
      [{ text: 'পরে', style: 'cancel' }, { text: 'ওকে, আমি রাজি', onPress: () => void setFs(true) }]);
  }, [fsBusy, isBusy, fsEnabled, canTakeCalls, setFs, supabase]);
  useEffect(() => {
    void loadFs();
    const timer = setInterval(() => { if (AppState.currentState === 'active') void loadFs(); }, 45_000);
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') void loadFs(); });
    return () => { clearInterval(timer); sub.remove(); };
  }, [loadFs]);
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
      presenceCache.value = { online: row.is_online, busy: row.is_busy, modes: { audio: row.accepts_audio, video: row.accepts_video } };
    } else setStatusError('Presence তথ্য পাওয়া যায়নি।');
    setStatusLoading(false);
  }, [supabase, id]);

  const loadRates = useCallback(async () => {
    const { data, error } = await supabase.from('cash_rates').select('media,listener_paisa');
    if (error || !data) return;
    const r = Object.fromEntries((data as { media: string; listener_paisa: number }[]).map((row) => [row.media, Number(row.listener_paisa)]));
    if (Number.isFinite(r.audio) && Number.isFinite(r.video)) setRates({ audio: r.audio as number, video: r.video as number });
  }, [supabase]);

  const refreshAll = useCallback(async () => { await Promise.all([loadWallet(), loadPresence(), loadRates(), loadFs()]); }, [loadWallet, loadPresence, loadRates, loadFs]);

  useEffect(() => {
    void refreshAll();
    void supabase.from('listener_work_location').select('shared_at').eq('user_id', id).maybeSingle()
      .then(({ data }) => {
        setLocationShared(Boolean(data));
        const at = data ? new Date((data as { shared_at: string }).shared_at).getTime() : 0;
        // Auto: first time asks Allow once; after that refreshes silently about once a day.
        if (Date.now() - at > 20 * 3600 * 1000) void shareLocation(true);
      });
    const channel = supabase.channel('own-call-presence-' + id).on('postgres_changes', {
      event: 'UPDATE', schema: 'public', table: 'presence', filter: 'user_id=eq.' + id,
    }, ({ new: row }) => {
      const r = row as { is_busy?: boolean; is_online?: boolean; accepts_audio?: boolean; accepts_video?: boolean };
      if (typeof r.is_busy === 'boolean') setIsBusy(r.is_busy);
      if (Date.now() - lastToggleAt.current < 6000) return; // stale echo of an earlier write
      if (typeof r.is_online === 'boolean') {
        setIsOnline(r.is_online);
        presenceCache.value = { online: r.is_online, busy: Boolean(r.is_busy), modes: { audio: r.accepts_audio ?? true, video: r.accepts_video ?? true } };
      }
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
      // Only last_seen: never write the modes here, a stale screen value would undo the Listener's switch.
      const { data, error } = await supabase.from('presence').update({
        last_seen: new Date().toISOString(),
      }).eq('user_id', id).eq('is_online', true).select('user_id').maybeSingle();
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

  useEffect(() => {
    let alive = true;
    getBookingAdapter().listBookings({ listenerId: id }).then((list) => {
      const next = list.filter((b) => (b.status === 'confirmed' || b.status === 'active') && b.endsAt > Date.now()).sort((x, y) => x.startsAt - y.startsAt)[0];
      if (alive) setNextBooking(next ? { startsAt: next.startsAt, endsAt: next.endsAt, media: String((next as { media?: string }).media ?? 'audio') } : null);
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [id]);

  const { onSettled, state: callState } = useCall();
  useEffect(() => onSettled(() => void refreshAll()), [onSettled, refreshAll]);

  async function toggle(media: 'audio' | 'video') {
    if (statusLoading || isBusy) return;
    const next: Modes = isOnline ? { ...modes, [media]: !modes[media] } : { audio: media === 'audio', video: media === 'video' };
    const nextOnline = next.audio || next.video || fsEnabled;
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
    lastToggleAt.current = Date.now();
    const { data, error } = await supabase.from('presence').update({
      is_online: nextOnline, accepts_audio: next.audio, accepts_video: next.video, last_seen: new Date().toISOString(),
    }).eq('user_id', id).eq('is_busy', false).select('user_id').maybeSingle();
    lastToggleAt.current = Date.now();
    if (error || !data) setStatusError('স্ট্যাটাস পরিবর্তন করা যায়নি।');
    else { setIsOnline(nextOnline); setModes(next); }
    setStatusLoading(false);
  }

  async function goOnline() {
    if (onBreak) { await supabase.rpc('v3_set_break', { p_on: false, p_minutes: null }); setOnBreak(false); }
    if (!isOnline) await toggle(modes.video && !modes.audio ? 'video' : 'audio');
  }

  async function takeBreak() {
    const { error } = await supabase.rpc('v3_set_break', { p_on: true, p_minutes: 30 });
    if (error) setStatusError('বিরতি এখন চালু করা যায়নি।'); else { setStatusError(''); setOnBreak(true); }
  }

  async function goOffline() {
    setStatusLoading(true);
    const { error } = await supabase.from('presence').update({ is_online: false, last_seen: new Date().toISOString() })
      .eq('user_id', id).eq('is_busy', false);
    if (error) setStatusError('স্ট্যাটাস পরিবর্তন করা যায়নি।');
    else {
      setIsOnline(false);
      // Offline means all three switches off, so Friendly does not stay switched on behind an offline status.
      if (fsEnabled) { const r = await supabase.rpc('fs_set_enabled', { p_on: false }); if (!r.error) setFsEnabled(r.data === true); }
    }
    setStatusLoading(false);
  }

  async function shareLocation(auto = false) {
    if (locationBusy) return;
    setLocationBusy(true);
    setLocationMsg('');
    try {
      let perm = await Location.getForegroundPermissionsAsync();
      // Auto refresh never prompts: the permission is asked on the login permission page.
      if (perm.status !== 'granted' && auto) return;
      if (perm.status !== 'granted') perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') {
        if (auto) return;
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
      setLocationMsg('আনুমানিক লোকেশন নিজে নিজেই আপডেট হয়। শুধু অ্যাডমিন এটি দেখতে পারবেন।');
    } catch {
      if (auto) return;
      setLocationMsg('লোকেশন পাওয়া যায়নি। আবার চেষ্টা করুন, অথবা এড়িয়ে যান।');
    } finally {
      setLocationBusy(false);
    }
  }

  const statusText = statusLoading ? 'অবস্থা দেখা হচ্ছে…'
    : isBusy ? 'সেশনে ব্যস্ত'
    : isOnline ? (canTakeCalls ? (presenceFresh ? 'প্রস্তুত আছেন — সেশনের অপেক্ষায়' : 'সংযোগ যাচাই হচ্ছে। সেশন পেতে অ্যাপটি খোলা রাখুন।') : 'প্রস্তুত (অন্য ডিভাইস বা ওয়েবসাইট থেকে)')
    : 'অপ্রস্তুত — এখন সেশন আসবে না';

  const bookingOn = true;
  const statusTone = isBusy ? '#FDE68A' : isOnline ? colors.mintSoft : '#E2E8F0';

  return (
    <Screen deep title="অপূর্ণতা" subtitle={`${profile.nickname || 'বন্ধু'} • শ্রোতা`} onRefresh={() => { setRefreshing(true); void refreshAll().finally(() => setRefreshing(false)); }} refreshing={refreshing}
      right={<HeaderIcon glyph={<BellIcon color={colors.white} />} label="নোটিশ বোর্ড" onPress={() => nav.push({ name: 'announcements' })} />}>
      {bookingOn ? <UpcomingBookingCard /> : null}
      <HomeUpdateButton role="b" callBusy={callState.busy || callState.active || Boolean(callState.incoming)} />
      <HomeSupportCard />
      <StoryRoom onPaid={loadWallet} />
      <View style={{ borderRadius: 28, backgroundColor: colors.canopy, borderWidth: 1, borderColor: 'rgba(45,212,191,0.35)', padding: 15, overflow: 'hidden', gap: 11 }}>
        <View style={{ position: 'absolute', right: -40, top: -40, width: 150, height: 150, borderRadius: 75, backgroundColor: 'rgba(45,212,191,0.12)' }} />
        <View style={{ position: 'absolute', left: -36, bottom: -44, width: 140, height: 140, borderRadius: 70, backgroundColor: 'rgba(244,147,122,0.10)' }} />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
          <Pressable accessibilityRole="button" accessibilityLabel={isOnline ? 'অফলাইন হন' : 'অনলাইন হন'} disabled={statusLoading || isBusy}
            onPress={() => void (isOnline ? goOffline() : toggle('audio'))}
            style={{ width: 82, height: 82, borderRadius: 41, borderWidth: 2, borderColor: 'rgba(45,212,191,0.4)', backgroundColor: 'rgba(45,212,191,0.12)', alignItems: 'center', justifyContent: 'center' }}>
            <View style={{ width: 58, height: 58, borderRadius: 29, backgroundColor: isOnline ? colors.mint : colors.muted, alignItems: 'center', justifyContent: 'center' }}>
              <PowerIcon size={28} color="#0B1926" />
            </View>
          </Pressable>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={{ color: colors.gold, fontSize: 25, fontWeight: '800' }}>{isBusy ? 'আপনি সেশনে আছেন' : onBreak ? 'আপনি বিরতিতে' : isOnline ? 'আপনি অনলাইন' : 'আপনি অফলাইন'}</Text>
            <Text style={{ color: 'rgba(248,250,252,0.85)', fontSize: 12.5 }}>{statusText}</Text>
          </View>
        </View>
        <View style={{ flexDirection: 'row', borderRadius: 18, borderWidth: 1, borderColor: colors.border, backgroundColor: 'rgba(6,18,28,0.55)', padding: 5, gap: 4 }}>
          {([['অনলাইন', isOnline && !onBreak, () => void goOnline()], ['বিরতি', onBreak, () => void takeBreak()], ['অফলাইন', !isOnline && !onBreak, () => void goOffline()]] as const).map(([l, on, fn]) => (
            <Pressable key={l} accessibilityRole="button" accessibilityState={{ selected: on }} disabled={statusLoading || isBusy} onPress={fn}
              style={{ flex: 1, alignItems: 'center', borderRadius: 14, paddingVertical: 10, backgroundColor: on ? colors.mint : 'transparent' }}>
              <Text style={{ color: on ? '#0B1926' : 'rgba(248,250,252,0.8)', fontWeight: '800', fontSize: 14 }}>{l}</Text>
            </Pressable>))}
        </View>
        {callSlot}
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {(['audio', 'video'] as const).map((m) => {
            const on = isOnline && modes[m]; const c = m === 'audio' ? colors.mint : colors.coral;
            return (
              <Pressable key={m} accessibilityRole="switch" accessibilityLabel={m === 'audio' ? 'অডিও সেশন প্রস্তুতি' : 'ভিডিও সেশন প্রস্তুতি'} accessibilityState={{ checked: on, disabled: statusLoading || isBusy }}
                disabled={statusLoading || isBusy} onPress={() => void toggle(m)}
                style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderRadius: 16, borderWidth: 1.5, borderColor: on ? c : colors.border, backgroundColor: 'rgba(16,53,66,0.65)', paddingHorizontal: 12, paddingVertical: 12, minHeight: 56, gap: 6, opacity: statusLoading || isBusy ? 0.5 : 1 }}>
                <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  {m === 'audio' ? <MicIcon size={20} color={c} /> : <VideoIcon size={20} color={c} />}
                  <Text numberOfLines={2} style={{ flex: 1, color: '#F8FAFC', fontWeight: '800', fontSize: 13, lineHeight: 17 }}>{m === 'audio' ? 'অডিও সেশন' : 'ভিডিও সেশন'}</Text>
                </View>
                <CheckCircleIcon size={20} color={on ? c : colors.muted} on={on} />
              </Pressable>);
          })}
        </View>
        {fsSelected ? (
          <Pressable accessibilityRole="switch" accessibilityLabel="Full Friendly Session" accessibilityState={{ checked: fsEnabled, disabled: fsBusy }} disabled={fsBusy} onPress={() => void toggleFs()}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 16, borderWidth: 1.5, borderColor: fsEnabled ? '#F5C451' : colors.border, backgroundColor: 'rgba(16,53,66,0.65)', paddingHorizontal: 12, paddingVertical: 12, opacity: fsBusy ? 0.5 : 1 }}>
            <Text style={{ color: '#F5C451', fontSize: 16 }}>★</Text>
            <View style={{ flex: 1 }}>
              <Text style={{ color: '#F8FAFC', fontWeight: '800', fontSize: 14 }}>Full Friendly Session</Text>
              {fsOffers[0] ? <Text style={{ color: '#F5C451', fontSize: 12.5, fontWeight: '800' }}>{`${fsOffers[0].name} · ${Math.round(fsOffers[0].seconds / 60)} মিনিট · আপনি পাবেন ${taka(fsOffers[0].listener_paisa)}`}{fsOffers.length > 1 ? ` (আরও ${fsOffers.length - 1}টি অফার)` : ''}</Text> : null}
              <Text style={{ color: colors.textSoft, fontSize: 11.5 }}>{fsEnabled ? (isOnline ? 'চালু আছে, ফ্রেন্ডলি সেশনের অনুরোধ পাবেন' : 'চালু আছে। সেশন পেতে অনলাইনে থাকুন') : 'বন্ধ আছে। চালু করতে চাপুন'}</Text>
            </View>
            <CheckCircleIcon size={20} color={fsEnabled ? '#F5C451' : colors.muted} on={fsEnabled} />
          </Pressable>
        ) : null}
        {fsSelected && fsEnabled && fsOffers.length > 0 ? (
          <View style={{ borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: 'rgba(16,53,66,0.45)', padding: 10, gap: 6 }}>
            <Pressable accessibilityRole="button" accessibilityLabel="সব অফার দেখুন" onPress={() => setFsShowAll((v) => !v)}>
              <Text style={{ color: '#F5C451', fontWeight: '800', fontSize: 13 }}>{fsShowAll ? 'অফার লুকান ▲' : `সব অফার দেখুন (${fsOffers.length}টি) ▼`}</Text>
            </Pressable>
            {fsShowAll ? fsOffers.map((o) => (
              <View key={o.id} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                <Text style={{ color: '#F8FAFC', fontSize: 12.5, flex: 1 }}>{`${o.name} · ${Math.round(o.seconds / 60)} মিনিট`}</Text>
                <Text style={{ color: '#F5C451', fontSize: 12.5, fontWeight: '800' }}>{`আপনি পাবেন ${taka(o.listener_paisa)}`}</Text>
              </View>
            )) : null}
          </View>
        ) : null}
        {isOnline && !canTakeCalls && !isBusy && <Button variant="light" label="সব জায়গা থেকে অপ্রস্তুত হন" onPress={() => void goOffline()} />}
        {statusLoading ? <ListState state="loading" title="প্রস্তুতির অবস্থা দেখা হচ্ছে…" /> : statusError ? <><Banner text={statusError} /><ListState state="error" title="প্রস্তুতির অবস্থা আবার দেখুন" onRetry={() => void loadPresence()} /></> : null}
      </View>

      <Pressable accessibilityRole="button" accessibilityLabel="ওয়ালেট খুলুন" onPress={() => nav.setTab('wallet')}
        style={{ borderRadius: 22, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, padding: 16, gap: 4 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text style={{ color: colors.textSoft, fontSize: 13 }}>আমার ওয়ালেট</Text>
          <Text style={{ color: colors.gold, backgroundColor: 'rgba(242,201,107,0.14)', fontSize: 11, fontWeight: '700', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8, overflow: 'hidden' }}>বিকাশ/নগদ</Text>
        </View>
        <Text style={{ color: colors.gold, fontSize: 32, fontWeight: '800' }} adjustsFontSizeToFit numberOfLines={1}>{balance === null ? '৳…' : taka(balance)}</Text>
        <Text style={{ color: colors.textSoft, fontSize: 12 }}>আয়, উত্তোলন ও ইতিহাস দেখুন ›</Text>
      </Pressable>

      {nextBooking ? (
        <Pressable accessibilityRole="button" onPress={() => nav.setTab('booking')}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 14, borderRadius: 22, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, padding: 14 }}>
          <View style={{ borderRadius: 18, backgroundColor: colors.coral, paddingHorizontal: 12, paddingVertical: 10, alignItems: 'center' }}>
            <Text style={{ color: '#0B1926', fontWeight: '800', fontSize: 18 }}>{clock(nextBooking.startsAt).replace(/\s?(AM|PM)/i, '')}</Text>
            <Text style={{ color: '#0B1926', fontWeight: '800', fontSize: 12 }}>{/PM/i.test(clock(nextBooking.startsAt)) ? 'PM' : 'AM'}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.coral, fontWeight: '700', fontSize: 12.5 }}>পরবর্তী বুকিং</Text>
            <Text style={{ color: colors.text, fontWeight: '800', fontSize: 16 }}>{nextBooking.media === 'video' ? 'ভিডিও সেশন' : 'অডিও সেশন'}</Text>
            <Text style={{ color: colors.textSoft, fontSize: 12 }}>{`${clock(nextBooking.startsAt)} – ${clock(nextBooking.endsAt)}`}</Text>
          </View>
          <Text style={{ color: colors.mint, fontSize: 22 }}>›</Text>
        </Pressable>) : null}

      <OnlinePeopleStrip title="অনলাইন গেস্ট" />
      <ChatHomeCard />
      <RingReadinessCard />
      <BreakCard />

      <RewardsCard />

      <NoticeBoard />

      <Card>
        <H2>কাজের এলাকা (ঐচ্ছিক)</H2>
        <P soft small>একবার Allow দিলে আপনার কাজের এলাকার আনুমানিক লোকেশন নিজে নিজেই আপডেট হয় (দিনে একবার, অ্যাপ খোলা থাকলে)। এটি প্রায় ১ কিমি পর্যন্ত গোল করা হয় এবং শুধু অ্যাডমিন দেখেন। Allow না দিলেও সব ফিচার ব্যবহার করতে পারবেন।</P>
        <Button variant="ghost" busy={locationBusy} label={locationShared ? 'লোকেশন আবার শেয়ার করুন' : 'আনুমানিক লোকেশন শেয়ার করুন'} onPress={() => void shareLocation(false)} />
        {locationMsg ? <P small>{locationMsg}</P> : null}
      </Card>
    </Screen>
  );
}


/**
 * Keeps an online Listener's presence fresh on every screen (booking slots, messages, profile…), not only on
 * Home. The Home screen unmounts when another page opens, which used to stop the 25 s ping and show the Listener offline.
 */
export function ListenerPresenceKeeper() {
  const { supabase, profile } = useSignedIn();
  useEffect(() => {
    let alive = true;
    const ping = async () => {
      if (!alive || AppState.currentState !== 'active') return;
      await supabase.from('presence').update({ last_seen: new Date().toISOString() })
        .eq('user_id', profile.id).eq('is_online', true);
    };
    const timer = setInterval(() => void ping(), LIVE_CALL_TIMINGS.listenerPresencePingMs);
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') void ping(); });
    return () => { alive = false; clearInterval(timer); sub.remove(); };
  }, [supabase, profile.id]);
  return null;
}
