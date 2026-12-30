import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Modal, Platform, Pressable, Text, View } from 'react-native';
import createAgoraRtcEngine, {
  ChannelProfileType, ClientRoleType, type IRtcEngine,
} from 'react-native-agora';
import { callNative } from '@opurnota/call-native';
import { ensureCallPermissions } from '../call/agora';
import { useApp } from '../auth';
import { useV3 } from '../v3';
import { BrandLogo, Button, Card, H2, P } from '../ui';
import { CALL_VIOLET, CallBackdrop, HandsetIcon, PulseRings } from './callKit';
import { colors } from '../theme';

/** Token route lives on the live web (only it holds the Agora key). Override per build if needed. */
const TOKEN_URL = process.env.EXPO_PUBLIC_SCREEN_SHARE_URL || 'https://opurnota.app/api/screen-share-token';

interface Pending { id: string; status: 'requested' | 'accepted'; expires_at: string; kind?: 'screen' | 'call' }

/**
 * Support screen share (with two-way voice). Admin asks; nothing starts until the user taps Accept AND allows
 * Android's own screen-capture dialog. A banner is visible the whole time and one tap stops it. Never recorded,
 * never while a call/session is running (the server ends it). Android only.
 */
export function ScreenShareSupport() {
  const { supabase, session } = useApp();
  // Admin can switch screen share off. Then nothing is running most of the time, so check every 15 s instead of 3 s.
  // A flag the server does not know yet counts as ON (old behaviour).
  const v3 = useV3();
  const shareOff = v3.known('support.screen_share') && !v3.flag('support.screen_share');
  const slow = useRef(false);
  slow.current = shareOff;
  const requestRef = useRef(false);
  const lastPoll = useRef(0);
  const [request, setRequest] = useState<Pending | null>(null);
  const [live, setLive] = useState(false);
  const [liveKind, setLiveKind] = useState<'screen' | 'call'>('screen');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [left, setLeft] = useState(0);
  const engine = useRef<IRtcEngine | null>(null);
  const shareId = useRef<string | null>(null);
  const busyRef = useRef(false);
  const kindRef = useRef<'screen' | 'call'>('screen');

  const stopMedia = useCallback(() => {
    const e = engine.current; engine.current = null;
    if (e) { try { e.stopScreenCapture(); e.leaveChannel(); e.release(); } catch { /* already released */ } }
    callNative?.stopScreenShare();
  }, []);

  const stopAll = useCallback(async (tellServer: boolean) => {
    const id = shareId.current;
    shareId.current = null;
    stopMedia();
    setLive(false);
    if (tellServer && id) await supabase.rpc('screen_share_end', { p_id: id });
  }, [stopMedia, supabase]);

  const fetchToken = useCallback(async (id: string) => {
    const { data } = await supabase.auth.getSession();
    const jwt = data.session?.access_token;
    if (!jwt) throw new Error('signed_out');
    const response = await fetch(TOKEN_URL, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt}` },
      body: JSON.stringify({ shareId: id }),
    });
    if (!response.ok) throw new Error('token');
    return (await response.json()) as { appId: string; uid: number; channel: string; token: string };
  }, [supabase]);

  const poll = useCallback(async () => {
    if (busyRef.current || Platform.OS !== 'android' || !callNative?.canShareScreen) return;
    lastPoll.current = Date.now();
    const { data, error: rpcError } = await supabase.rpc('screen_share_pending');
    if (rpcError) return;
    const pending = (data as Pending | null) ?? null;
    if (shareId.current) {
      // Sharing: stop when the server ended it (admin stopped, a call started) or the user stopped it in the notification.
      if (!pending || pending.id !== shareId.current || (kindRef.current === 'screen' && !callNative.isScreenShareRunning())) await stopAll(Boolean(pending));
      return;
    }
    const next = pending && pending.status === 'requested' ? pending : null;
    requestRef.current = next !== null;
    setRequest(next);
  }, [stopAll, supabase]);

  useEffect(() => {
    if (!session || Platform.OS !== 'android' || !callNative?.canShareScreen) return undefined;
    void poll();
    const timer = setInterval(() => {
      if (AppState.currentState !== 'active' && !shareId.current) return;
      // Switch OFF: only every 15 s, but keep 3 s while a request is showing or a share/call is running.
      if (slow.current && !shareId.current && !requestRef.current && Date.now() - lastPoll.current < 14_000) return;
      void poll();
    }, 3000);
    return () => clearInterval(timer);
  }, [poll, session]);

  useEffect(() => () => { if (shareId.current) void stopAll(true); }, [stopAll]);

  useEffect(() => {
    if (!request) return undefined;
    const tick = () => setLeft(Math.max(0, Math.ceil((new Date(request.expires_at).getTime() - Date.now()) / 1000)));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [request]);

  async function decline() {
    if (!request) return;
    setBusy(true);
    await supabase.rpc('screen_share_respond', { p_id: request.id, p_accept: false });
    setBusy(false);
    setRequest(null);
  }

  async function accept() {
    if (!request || !callNative) return;
    const id = request.id;
    setBusy(true); busyRef.current = true; setError('');
    try {
      if (!(await ensureCallPermissions('audio'))) throw new Error('মাইকের অনুমতি দিন, তাহলে সাপোর্টের সাথে কথা বলা যাবে।');
      // 1) Android's own "start recording or casting?" dialog; the foreground service starts only if allowed.
      const isCall = request.kind === 'call';
      if (!isCall && !(await callNative.prepareScreenShare())) {
        await supabase.rpc('screen_share_respond', { p_id: id, p_accept: false });
        setRequest(null);
        return;
      }
      // 2) Only now tell the server "accepted"; the admin sees the screen after this.
      const { error: acceptError } = await supabase.rpc('screen_share_respond', { p_id: id, p_accept: true });
      if (acceptError) throw new Error(/user_in_session/.test(acceptError.message)
        ? 'এখন কল বা সেশন চলছে। শেষ হলে আবার চেষ্টা করুন।' : 'অনুরোধটির মেয়াদ শেষ হয়েছে।');
      shareId.current = id;
      const t = await fetchToken(id);
      const e = createAgoraRtcEngine();
      engine.current = e;
      e.initialize({ appId: t.appId, channelProfile: ChannelProfileType.ChannelProfileCommunication });
      // No time limit: renew the 30-minute token shortly before it expires, for as long as the share is open.
      e.registerEventHandler({
        // Admin call: when the admin leaves the channel, end the call here too (no "stuck" call on this phone).
        onUserOffline: () => { if (kindRef.current === 'call' && shareId.current === id) void stopAll(true); },
        onTokenPrivilegeWillExpire: () => {
          const current = shareId.current;
          if (current) void fetchToken(current).then((next) => engine.current?.renewToken(next.token)).catch(() => undefined);
        },
      });
      e.enableAudio();
      e.setDefaultAudioRouteToSpeakerphone(true);
      if (!isCall) {
        const started = e.startScreenCapture({
          captureAudio: false, captureVideo: true,
          videoParams: { dimensions: { width: 720, height: 1280 }, frameRate: 12, bitrate: 0 },
        });
        if (started < 0) throw new Error('স্ক্রিন শেয়ার শুরু করা যায়নি।');
      }
      const joined = e.joinChannel(t.token, t.channel, t.uid, {
        clientRoleType: ClientRoleType.ClientRoleBroadcaster,
        channelProfile: ChannelProfileType.ChannelProfileCommunication,
        publishMicrophoneTrack: true, publishCameraTrack: false,
        publishScreenCaptureVideo: !isCall, publishScreenCaptureAudio: false,
        autoSubscribeAudio: true, autoSubscribeVideo: false,
      });
      if (joined < 0) throw new Error('সংযোগ করা যায়নি।');
      setRequest(null);
      kindRef.current = isCall ? 'call' : 'screen';
      setLiveKind(kindRef.current);
      setLive(true);
    } catch (e) {
      await stopAll(true);
      setError(e instanceof Error && /[ঀ-৿]/.test(e.message) ? e.message : 'স্ক্রিন শেয়ার শুরু করা যায়নি। আবার চেষ্টা করুন।');
    } finally {
      setBusy(false); busyRef.current = false;
    }
  }

  return (
    <>
      {request?.kind === 'call' ? (
        <Modal visible transparent={false} animationType="slide" statusBarTranslucent onRequestClose={() => void decline()}>
          <CallBackdrop style={{ paddingTop: 80, paddingBottom: 56, alignItems: 'center', justifyContent: 'space-between' }}>
            <View style={{ alignItems: 'center', gap: 10, paddingHorizontal: 28 }}>
              <View style={{ paddingHorizontal: 14, paddingVertical: 6, borderRadius: 16, backgroundColor: 'rgba(196,181,253,0.18)', borderWidth: 1, borderColor: CALL_VIOLET.accent }}>
                <Text style={{ color: CALL_VIOLET.accent, fontWeight: '800', fontSize: 13 }}>অফিসিয়াল অপূর্ণতা অ্যাডমিন কল</Text>
              </View>
              <View style={{ marginTop: 34, width: 150, height: 150, alignItems: 'center', justifyContent: 'center' }}>
                <PulseRings size={150} active />
                <View style={{ borderWidth: 3, borderColor: CALL_VIOLET.accent, borderRadius: 78, padding: 3 }}><BrandLogo size={138} round={69} /></View>
              </View>
              <Text style={{ marginTop: 22, color: '#fff', fontSize: 27, fontWeight: '800' }}>অপূর্ণতা সাপোর্ট</Text>
              <Text style={{ color: CALL_VIOLET.accent, fontSize: 16, fontWeight: '700' }}>বিনামূল্যের কল · কোনো টাকা কাটা হবে না</Text>
              <Text style={{ color: 'rgba(255,255,255,0.72)', textAlign: 'center', fontSize: 14, marginTop: 6 }}>এটি সাধারণ কল নয়। অ্যাডমিন টিম আপনার সাথে কথা বলতে চাইছে।</Text>
              {error ? <Text style={{ color: '#FDBA74', fontSize: 13 }}>{error}</Text> : null}
              <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: 13 }}>{left > 0 ? `${left} সেকেন্ডের মধ্যে ধরুন` : 'অনুরোধের মেয়াদ শেষ'}</Text>
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-around', width: '100%', paddingHorizontal: 40 }}>
              <Pressable accessibilityRole="button" accessibilityLabel="কেটে দিন" disabled={busy} onPress={() => void decline()} style={{ alignItems: 'center', gap: 8 }}>
                <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: '#E11D48', alignItems: 'center', justifyContent: 'center' }}><HandsetIcon size={32} down /></View>
                <Text style={{ color: '#fff' }}>কেটে দিন</Text>
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel="কল ধরুন" disabled={busy || left <= 0} onPress={() => void accept()} style={{ alignItems: 'center', gap: 8, opacity: left <= 0 ? 0.4 : 1 }}>
                <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: '#16A34A', alignItems: 'center', justifyContent: 'center' }}><HandsetIcon size={32} /></View>
                <Text style={{ color: '#fff' }}>কল ধরুন</Text>
              </Pressable>
            </View>
          </CallBackdrop>
        </Modal>
      ) : null}
      <Modal visible={Boolean(request) && request?.kind !== 'call'} transparent animationType="fade" onRequestClose={() => void decline()}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', padding: 24 }}>
          <Card>
            <H2>{request?.kind === 'call' ? 'অপূর্নতা সাপোর্ট আপনাকে কল করছে' : 'সাপোর্ট আপনার স্ক্রিন দেখতে চাইছে'}</H2>
            <P soft>{request?.kind === 'call' ? 'এটি বিনামূল্যের অডিও কল। আপনার ব্যালেন্স বা আয় থেকে কিছু কাটা হবে না। কিছু রেকর্ড হবে না।' : 'অনুমতি দিলে অপূর্নতা সাপোর্ট আপনার ফোনের স্ক্রিন দেখতে পাবে এবং আপনারা কথা বলতে পারবেন (আপনার মাইক চালু হবে)। কিছু রেকর্ড হবে না। যেকোনো সময় এক চাপেই বন্ধ করতে পারবেন। পাসওয়ার্ড বা OTP দেখানোর আগে বন্ধ করুন।'}</P>
            {error ? <P small>{error}</P> : null}
            <P small soft>{left > 0 ? `${left} সেকেন্ডের মধ্যে সিদ্ধান্ত নিন` : 'অনুরোধের মেয়াদ শেষ'}</P>
            <View style={{ gap: 8, marginTop: 8 }}>
              <Button label={request?.kind === 'call' ? 'কল ধরুন' : 'অনুমতি দিন'} busy={busy} disabled={left <= 0} onPress={() => void accept()} />
              <Button label={request?.kind === 'call' ? 'কেটে দিন' : 'না, দরকার নেই'} variant="outline" disabled={busy} onPress={() => void decline()} />
            </View>
          </Card>
        </View>
      </Modal>
      {live ? (
        <View style={{ position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: liveKind === 'call' ? '#1E0B4B' : colors.danger, paddingTop: 36, paddingBottom: 8, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 10, zIndex: 9999, elevation: 20 }}>
          <Text style={{ color: '#fff', flex: 1, fontSize: 13, fontWeight: '600' }}>{liveKind === 'call' ? 'অপূর্ণতা সাপোর্ট · বিনামূল্যের কল চলছে' : 'আপনার স্ক্রিন সাপোর্টকে দেখানো হচ্ছে · মাইক চালু'}</Text>
          <Button label={liveKind === 'call' ? 'কল শেষ' : 'বন্ধ করুন'} variant="light" onPress={() => void stopAll(true)} />
        </View>
      ) : null}
    </>
  );
}
