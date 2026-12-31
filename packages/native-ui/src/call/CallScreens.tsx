import { useCallback, useEffect, useRef, useState } from 'react';
import { BusyNoticeCard } from './BusyNoticeCard';
import { AfterCallCard } from '../safety/SafetyPanels';
import { Alert, AppState, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { callNative } from '@opurnota/call-native';
import { RtcSurfaceView } from 'react-native-agora';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSignedIn } from '../auth';
import { count, taka } from '../format';
import { colors } from '../theme';
import { Banner, Button, P } from '../ui';
import { useGuestFreeOffer } from '../guest-free-offer';
import { useCall } from './CallProvider';
import { useSessionTopic } from '../v3-screens';
import { useCaptureProtection } from './screen-protection';
import { VideoCallChat } from './CallChat';
import { WaitingScreen } from './WaitingScreen';

const mediaName = { audio: 'অডিও সেশন', video: 'ভিডিও সেশন' } as const;

type FsSession = { id: string; name: string; seconds: number; guest_paisa: number; charge_mode: 'full' | 'per_minute'; online: number };

/** Full Friendly Session card: every Guest sees it; 0 selected Listeners online = it does not call. */
function FullFriendlyCard() {
  const { supabase } = useSignedIn();
  const { state, startCall } = useCall();
  const [list, setList] = useState<FsSession[]>([]);
  const [open, setOpen] = useState(false);
  const [direct, setDirect] = useState(false);
  const [people, setPeople] = useState<{ id: string; nickname: string | null }[]>([]);
  const [target, setTarget] = useState<{ id: string; nickname: string | null } | null>(null);
  const openCard = async () => {
    setTarget(null);
    setOpen(true);
    if (direct) {
      const r = await supabase.rpc('fs_direct_listeners');
      setPeople(!r.error && Array.isArray(r.data) ? (r.data as { id: string; nickname: string | null }[]) : []);
    }
  };
  const load = useCallback(async () => {
    const d = await supabase.rpc('fs_can_direct');
    if (!d.error) setDirect(d.data === true);
    const { data } = await supabase.rpc('fs_sessions_public');
    if (Array.isArray(data)) setList([...(data as FsSession[])].sort((a, b) => a.guest_paisa - b.guest_paisa));
  }, [supabase]);
  useEffect(() => {
    void load();
    const t = setInterval(() => { if (AppState.currentState === 'active') void load(); }, 8000);
    return () => clearInterval(t);
  }, [load]);
  if (!list.length) return null;
  const online = list[0]?.online ?? 0;
  const biggest = list.reduce((a, b) => (b.guest_paisa < a.guest_paisa ? b : a), list[0]!);
  const pick = async (s: FsSession) => {
    setOpen(false);
    let note = 'ব্যালেন্সে পুরো টাকা না থাকলে সেশন শুরু হবে না।';
    try {
      const t = await supabase.rpc('fs_terms');
      const txt = (t.data as { guest?: string | null } | null)?.guest;
      if (!t.error && txt) note = txt;
    } catch { /* default text */ }
    Alert.alert('Full Friendly Session', `${count(Math.round(s.seconds / 60))} মিনিটের ভিডিও সেশন। দাম ${taka(s.guest_paisa)}। ${s.charge_mode === 'full' ? 'সংযোগ হলে পুরো টাকা কাটা হবে।' : 'ব্যবহৃত মিনিট অনুযায়ী টাকা কাটা হবে।'}\n\n${note}\n\nশুরু করবেন?`, [
      { text: 'না', style: 'cancel' },
      { text: 'শুরু করুন', onPress: () => void startCall('video', undefined, false, { id: s.id, guest_paisa: s.guest_paisa, listener: target?.id }) },
    ]);
  };
  return (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel="Full Friendly Session" disabled={state.busy || online === 0} onPress={() => void openCard()}
        style={{ alignItems: 'center', gap: 4, backgroundColor: colors.deep, borderColor: '#F5C451', borderWidth: 1.5, borderRadius: 18, padding: 7, opacity: state.busy || online === 0 ? 0.55 : 1 }}>
        <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: 'rgba(245,196,81,0.18)', alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: '#F5C451', fontSize: 16 }}>★</Text>
        </View>
        <View style={{ alignSelf: 'stretch' }}>
          <Text style={{ textAlign: 'center', color: '#F8FAFC', fontSize: 13, fontWeight: '800' }}>{biggest.name}</Text>
          <Text style={{ textAlign: 'center', color: '#F5C451', fontSize: 11.5, fontWeight: '700' }}>{`${count(Math.round(biggest.seconds / 60))} মিনিট • ${taka(biggest.guest_paisa)}`}{list.length > 1 ? ' • আরও অফার' : ''}</Text>
          <Text style={{ textAlign: 'center', color: online > 0 ? '#F8FAFC' : colors.textSoft, fontSize: 11, marginTop: 1 }}>{online > 0 ? `${count(online)} জন অনলাইন` : 'এখন কেউ নেই'}</Text>
        </View>
      </Pressable>
      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' }} onPress={() => setOpen(false)}>
          <View style={{ backgroundColor: colors.deep, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, gap: 10 }}>
            {direct && !target ? (
              <>
                <Text style={{ color: '#F8FAFC', fontSize: 16, fontWeight: '800' }}>শ্রোতা বেছে নিন</Text>
                {people.length === 0 ? <Text style={{ color: colors.textSoft }}>এখন কোনো শ্রোতা অনলাইনে নেই।</Text> : null}
                {people.map((p) => (
                  <View key={p.id} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderColor: '#F5C451', borderWidth: 1, borderRadius: 14, padding: 12 }}>
                    <Text style={{ color: '#F8FAFC', fontWeight: '800', flex: 1 }}>{p.nickname || 'শ্রোতা'}</Text>
                    <Pressable accessibilityRole="button" accessibilityLabel={`${p.nickname ?? 'শ্রোতা'}-এর সাথে সেশন শুরু করুন`} onPress={() => setTarget(p)} style={{ backgroundColor: '#F5C451', borderRadius: 12, paddingHorizontal: 16, paddingVertical: 8 }}>
                      <Text style={{ color: '#1B1B1B', fontWeight: '800' }}>সেশন</Text>
                    </Pressable>
                  </View>
                ))}
              </>
            ) : <>
            <Text style={{ color: '#F8FAFC', fontSize: 16, fontWeight: '800' }}>{target ? `${target.nickname ?? 'শ্রোতা'} এর জন্য সেশন বেছে নিন` : 'সেশন বেছে নিন'}</Text>
            {list.map((s) => (
              <Pressable key={s.id} accessibilityRole="button" onPress={() => void pick(s)} style={{ borderColor: '#F5C451', borderWidth: 1, borderRadius: 14, padding: 12 }}>
                <Text style={{ color: '#F8FAFC', fontWeight: '800' }}>{s.name}</Text>
                <Text style={{ color: '#F5C451', fontWeight: '700' }}>{count(Math.round(s.seconds / 60))} মিনিট • {taka(s.guest_paisa)}</Text>
                <Text style={{ color: colors.textSoft, fontSize: 11.5 }}>{s.charge_mode === 'full' ? 'সংযোগ হলে পুরো টাকা' : 'ব্যবহৃত মিনিট অনুযায়ী'}</Text>
              </Pressable>
            ))}
            </>}
          </View>
        </Pressable>
      </Modal>
    </>
  );
}

/** Guest home: start an audio or video session at the live rate, and see the last session's receipt. */
export function GuestCallButtons({ balancePaisa, online }: { balancePaisa?: number | null; online?: { audio: number; video: number } | null }) {
  const { state, rates, startCall, dismissBusyNotice } = useCall();
  const isFree = useGuestFreeOffer();
  return (
    <View style={{ gap: 8 }}>
      <View style={{ gap: 8 }}>
        {(['audio', 'video'] as const).map((m) => {
          const rate = rates[m];
          return (
            <Pressable key={m} accessibilityRole="button" accessibilityLabel={mediaName[m] + " শুরু করুন"} disabled={state.busy || !rate} onPress={() => void startCall(m, undefined, isFree(m))}
              style={{ alignItems: 'center', gap: 4, backgroundColor: colors.deep, borderColor: m === 'audio' ? colors.mint : colors.coral, borderWidth: 1.5, borderRadius: 18, padding: 7, opacity: state.busy || !rate ? 0.5 : 1 }}>
              <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: m === 'audio' ? 'rgba(45,212,191,0.16)' : 'rgba(244,147,122,0.2)', alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ color: m === 'audio' ? colors.mint : colors.coral, fontSize: 16 }}>{m === 'audio' ? '✆' : '▶'}</Text>
              </View>
              <View style={{ alignSelf: 'stretch' }}>
                <Text style={{ textAlign: 'center', color: '#F8FAFC', fontSize: 13, fontWeight: '800' }}>{m === 'audio' ? 'অডিও সেশন' : 'ভিডিও সেশন'}</Text>
                <Text style={{ textAlign: 'center', color: m === 'audio' ? colors.mint : colors.coral, fontSize: 11.5, fontWeight: '700' }}>{isFree(m) ? 'ফ্রি' : rate ? `${taka(rate)}/মিনিট` : '—'}</Text>
                {online ? <Text style={{ textAlign: 'center', color: online[m] > 0 ? '#F8FAFC' : colors.textSoft, fontSize: 11, marginTop: 1 }}>{online[m] > 0 ? `${count(online[m])} জন অনলাইন` : 'এখন কেউ নেই'}</Text> : null}
              </View>
            </Pressable>
          );
        })}
      </View>
      <FullFriendlyCard />
      <BusyNoticeCard busyNotice={state.busyNotice} onClose={dismissBusyNotice} />
      {!state.busy && state.status ? <P light small>{state.status}</P> : null}
      {state.receipt ? <P light small bold>{state.receipt}</P> : null}
      {balancePaisa === 0 && !isFree('audio') && !isFree('video') ? <P light small>সেশন শুরু করতে আগে টাকা যোগ করুন।</P> : null}
    </View>
  );
}

function useFsInfo(dispatchId: string | null) {
  const { supabase } = useSignedIn();
  const [info, setInfo] = useState<{ name: string; seconds: number; listener_paisa: number } | null>(null);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    setInfo(null);
    setLoaded(false);
    if (!dispatchId) return;
    let alive = true;
    void supabase.rpc('fs_offer_info', { p_dispatch: dispatchId }).then(({ data, error }) => {
      if (!alive) return;
      if (data) setInfo(data as typeof info);
      if (!error) setLoaded(true); // on error stay neutral: never call a friendly session "normal" by mistake
    });
    return () => { alive = false; };
  }, [supabase, dispatchId]);
  return { info, loaded };
}

function RoundButton({ label, onPress, on = false, danger = false }: { label: string; onPress: () => void; on?: boolean; danger?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: on }} onPress={onPress}
      style={{ minWidth: 72, minHeight: 56, paddingHorizontal: 12, borderRadius: 28, alignItems: 'center', justifyContent: 'center',
        backgroundColor: danger ? '#E11D48' : on ? colors.mintSoft : 'rgba(255,255,255,0.16)' }}>
      <Text style={{ color: danger ? '#FFFFFF' : on ? colors.deep : '#FFFFFF', fontWeight: '700', fontSize: 12, textAlign: 'center' }}>{label}</Text>
    </Pressable>
  );
}

function useElapsed(running: boolean) {
  const [start, setStart] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!running) { setStart(null); return; }
    setStart((s) => s ?? Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [running]);
  return start === null ? 0 : Math.floor((now - start) / 1000);
}

const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

/** True while the phone's lock screen is up (Android). Always false without the native module. */
function useDeviceLocked() {
  const [locked, setLocked] = useState(() => callNative?.isDeviceLocked() ?? false);
  useEffect(() => {
    if (!callNative) return;
    const check = () => setLocked(callNative?.isDeviceLocked() ?? false);
    const timer = setInterval(() => { if (AppState.currentState === 'active') check(); }, 1000);
    const sub = AppState.addEventListener('change', check);
    return () => { clearInterval(timer); sub.remove(); };
  }, []);
  return locked;
}

/**
 * Full-screen session layer for both apps: guest waiting for a listener, listener incoming
 * request (rings + vibrates), and the live session with controls.
 */
export function CallOverlay({ role }: { role: 'a' | 'b' }) {
  const call = useCall();
  const { profile } = useSignedIn();
  const { state } = call;
  const insets = useSafeAreaInsets();
  const incoming = role === 'b' && state.incoming && !state.callId ? state.incoming : null;
  const waiting = role === 'a' && state.requestId && !state.callId;
  const live = Boolean(state.callId && state.active);
  // "Connecting" = the Listener accepted but the server has not yet seen both sides' live sound/video (freeRemaining is filled when it has: the call really runs).
  // Once connected in this call it never comes back, so a short drop later shows the normal call screen.
  const connectedFor = useRef<string | null>(null);
  if (live && state.freeRemaining !== null) connectedFor.current = state.callId;
  const connecting = role === 'a' && live && connectedFor.current !== state.callId;
  const elapsed = useElapsed(live && state.remoteUid !== null && !connecting);
  const visible = Boolean(incoming || waiting || live);
  // After a connected call (never for calls that did not connect: lastPeer is only set when one did) the calling
  // screen stays open with the feedback options. Media is already stopped at this point (finish() ran).
  const [dismissedFor, setDismissedFor] = useState<string | null>(null);
  useEffect(() => { if (visible || !state.lastPeer) setDismissedFor(null); }, [visible, state.lastPeer]);
  const showAfter = Boolean(!visible && !state.busy && state.lastPeer && state.lastPeer !== dismissedFor);
  const topic = useSessionTopic(incoming?.dispatch_id ?? null);
  const { info: fsInfo, loaded: fsLoaded } = useFsInfo(incoming?.dispatch_id ?? null);
  const incomingNormalVideo = Boolean(incoming && incoming.media === 'video' && fsLoaded && !fsInfo);
  const locked = useDeviceLocked();
  const captureReady = useCaptureProtection('call', visible || showAfter || locked);
  if ((visible || showAfter || locked) && !captureReady) return null;

  // Over the lock screen only the session screen may show. Anything else (wallet, payout, tabs)
  // stays behind an opaque cover until the phone is unlocked.
  if (locked && !visible && !showAfter) {
    return (
      <Modal visible animationType="none" onRequestClose={() => undefined} statusBarTranslucent>
        <View style={{ flex: 1, backgroundColor: colors.deep, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
          <Text style={{ color: '#FFFFFF', fontSize: 18, fontWeight: '800', textAlign: 'center' }}>অপূর্ণতা</Text>
          <Text style={{ color: '#E2E8F0', marginTop: 8, textAlign: 'center' }}>চালিয়ে যেতে ফোন আনলক করুন।</Text>
        </View>
      </Modal>
    );
  }

  return (
    <Modal visible={visible || showAfter} animationType="fade" onRequestClose={() => { if (showAfter) setDismissedFor(state.lastPeer); }} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: incoming && fsInfo ? '#3B2A05' : colors.deep, paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16, paddingHorizontal: 20 }}>
        {incoming ? (
          <View style={{ flex: 1, justifyContent: 'space-between' }}>
            <View style={{ alignItems: 'center', gap: 8, marginTop: 40 }}>
              <Text style={{ color: colors.mintSoft, fontWeight: '700' }}>আয়িং সেশন</Text>
              <Text style={{ color: '#FFFFFF', fontSize: 28, fontWeight: '800' }}>অপূর্ণতা অতিথি</Text>
              <Text style={{ color: '#E2E8F0' }}>{mediaName[incoming.media]}</Text>
              {fsInfo ? (
                <View style={{ alignItems: 'center', gap: 8, marginTop: 6 }}>
                  <Text style={{ color: '#F5C451', fontSize: 20, fontWeight: '900', textAlign: 'center' }}>⭐ ফুল ফ্রেন্ডলি সেশন ⭐</Text>
                  <Text style={{ color: '#FDE68A', fontWeight: '700', textAlign: 'center' }}>এটি সাধারণ সেশন নয়</Text>
                  <View style={{ borderColor: '#F5C451', borderWidth: 1.5, borderRadius: 16, paddingVertical: 10, paddingHorizontal: 16, backgroundColor: 'rgba(245,196,81,0.12)', alignItems: 'center', gap: 2 }}>
                    <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 16, textAlign: 'center' }}>{fsInfo.name || 'Full Friendly Session'}</Text>
                    <Text style={{ color: '#F5C451', fontWeight: '800', textAlign: 'center' }}>{`${count(Math.round(fsInfo.seconds / 60))} মিনিট • আপনি পাবেন ${taka(fsInfo.listener_paisa)}`}</Text>
                  </View>
                </View>
              ) : null}
              {incomingNormalVideo ? (
                <View style={{ alignItems: 'center', gap: 4, marginTop: 6 }}>
                  <Text style={{ color: colors.mintSoft, fontSize: 18, fontWeight: '800', textAlign: 'center' }}>সাধারণ ভিডিও সেশন</Text>
                  <Text style={{ color: '#E2E8F0', fontSize: 12.5, textAlign: 'center' }}>এটি ফ্রেন্ডলি সেশন নয়</Text>
                </View>
              ) : null}
              {topic ? <Text style={{ color: colors.mintSoft, fontWeight: '700' }}>{`বিষয়: ${topic}`}</Text> : null}
              {state.prepError?.id === incoming.dispatch_id ? <Banner text={state.prepError.message} /> : null}
              {state.busy && state.status ? <Text style={{ color: '#E2E8F0' }}>{state.status}</Text> : null}
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-around' }}>
              <RoundButton label="প্রত্যাখ্যান" danger onPress={() => void call.respond(false)} />
              <RoundButton label="সেশন গ্রহণ করুন" on onPress={() => void call.respond(true)} />
            </View>
          </View>
        ) : waiting ? (
          <View style={{ flex: 1 }} />
        ) : live ? (
          <View style={{ flex: 1, gap: 12 }}>
            <View style={{ alignItems: 'center', gap: 4 }}>
              <Text style={{ color: '#FFFFFF', fontSize: 20, fontWeight: '800' }}>{state.media ? mediaName[state.media] : 'সেশন'}</Text>
              <Text style={{ color: colors.mintSoft, fontSize: 28, fontWeight: '800' }}>{mmss(elapsed)}</Text>
              <Text style={{ color: '#E2E8F0', fontSize: 12 }}>{state.status}</Text>
              {state.freeRemaining !== null && state.freeRemaining > 0 && role === 'a'
                ? <Text style={{ color: colors.mintSoft, fontSize: 12 }}>{`ফ্রি সময় বাকি ${state.freeRemaining} সেকেন্ড`}</Text> : null}
            </View>
            <View style={{ flex: 1, borderRadius: 20, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.06)' }}>
              {state.media === 'video' && state.remoteUid !== null && state.remoteVideoReady
                ? <RtcSurfaceView style={{ flex: 1 }} canvas={{ uid: state.remoteUid }} />
                : <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#E2E8F0' }}>{state.media === 'video' ? 'ভিডিও আসছে…' : 'সম্মানজনক কথোপকথন বজায় রাখুন।'}</Text></View>}
              {state.media === 'video' && state.fsKnown ? (
                <View pointerEvents="none" style={{ position: 'absolute', left: 10, top: 10, borderRadius: 999, paddingVertical: 4, paddingHorizontal: 10,
                  backgroundColor: state.fsLive ? 'rgba(245,196,81,0.92)' : 'rgba(14,134,121,0.85)' }}>
                  <Text style={{ color: state.fsLive ? '#2B1D00' : '#FFFFFF', fontSize: 11.5, fontWeight: '800' }}>
                    {state.fsLive ? `⭐ ফ্রেন্ডলি${state.fsRemaining !== null ? ` • ${mmss(state.fsRemaining)}` : ''}` : 'সাধারণ সেশন'}
                  </Text>
                </View>
              ) : null}
              {state.media === 'video' && state.agoraUid !== null && !state.cameraOff ? (
                <View style={{ position: 'absolute', right: 12, top: 12, width: 110, height: 150, borderRadius: 14, overflow: 'hidden' }}>
                  <RtcSurfaceView style={{ flex: 1 }} canvas={{ uid: 0 }} zOrderMediaOverlay />
                </View>
              ) : null}
              {state.recordingNotice ? (
                <View style={{ backgroundColor: 'rgba(15,23,42,0.55)', paddingVertical: 6, paddingHorizontal: 12, borderRadius: 999, margin: 8, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Text style={{ color: '#FCA5A5', fontSize: 10 }}>●</Text>
                  <Text style={{ color: '#E2E8F0', fontSize: 12, flexShrink: 1 }}>{state.recordingNotice}</Text>
                </View>
              ) : null}
              {state.media === 'video' && state.callId ? <VideoCallChat callKey={`call:${state.callId}`} myId={profile.id} /> : null}
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'center' }}>
              <RoundButton label={state.muted ? 'মাইক চালু' : 'মাইক বন্ধ'} on={state.muted} onPress={call.toggleMute} />
              <RoundButton label={state.speakerOn ? 'ইয়ারপিস' : 'স্পিকার'} on={state.speakerOn} onPress={call.toggleSpeaker} />
              <RoundButton label={state.soundOff ? 'শব্দ চালু' : 'শব্দ বন্ধ'} on={state.soundOff} onPress={call.toggleRemoteSound} />
              {state.media === 'video' && <RoundButton label={state.cameraOff ? 'ক্যামেরা চালু' : 'ক্যামেরা বন্ধ'} on={state.cameraOff} onPress={call.toggleCamera} />}
              {state.media === 'video' && <RoundButton label="ক্যামেরা ঘোরান" onPress={call.switchCamera} />}
            </View>
            <RoundButton label="সেশন শেষ করুন" danger onPress={() => void call.finish(true)} />
          </View>
        ) : showAfter && state.lastPeer ? (
          <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
            <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center' }} keyboardShouldPersistTaps="handled">
              <AfterCallCard key={state.lastPeer} peerId={state.lastPeer} sessionId={state.lastSession} paidSeconds={state.lastPaid}
                role={role === 'a' ? 'guest' : 'listener'} onClose={() => setDismissedFor(state.lastPeer)} />
            </ScrollView>
          </KeyboardAvoidingView>
        ) : null}
        {role === 'a' && (waiting || connecting) ? (
          <WaitingScreen phase={waiting ? 'waiting' : 'connecting'} media={state.media === 'video' ? 'video' : 'audio'} status={state.status} requestId={state.requestId}
            topInset={insets.top} bottomInset={insets.bottom} onCancel={() => void (waiting ? call.cancelRequest() : call.finish(true))} />
        ) : null}
      </View>
    </Modal>
  );
}
