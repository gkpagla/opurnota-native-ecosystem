import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, Vibration } from 'react-native';
import { LIVE_CALL_TIMINGS, sessionUserMessage } from '@opurnota/shared-core';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useSignedIn } from '../auth';
import { taka } from '../format';
import { randomId } from '../supabase';
import { AgoraSession, ensureCallPermissions, type MediaKind } from './agora';
import { callNative } from '@opurnota/call-native';
import { usePushRegistration } from './push';

/**
 * Native port of the live web components/call-panel.tsx call flow.
 * Same RPCs, same order, same timers and same messages:
 *  Guest:    cash_start_call -> wait on cash_dispatches -> media -> cash_confirm_call heartbeat -> cash_end_call
 *  Listener: cash_incoming -> cash_reserve_call_answer -> cash_confirm_call_answer (or cash_answer_call reject)
 * Billing is decided only by the server (cash_confirm_call deadline, cash_end_call settlement).
 * Media uses Agora (the live provider). The legacy WebRTC fallback is not in the native app yet.
 */

type Incoming = { dispatch_id: string; expires_at: string; caller_id: string; media: MediaKind };
type AgoraProvider = { provider: 'agora'; appId: string; uid: number; token: string };
type ProviderResponse = { provider: 'webrtc' } | AgoraProvider;

export interface CallState {
  busy: boolean;
  status: string;
  receipt: string;
  /** Listener of the call that just ended (Guest side), for the "block" card. */
  lastPeer: string | null;
  /** Dispatch id of that call, for the 5-star button. */
  lastSession: string | null;
  /** Paid seconds of that call (0 = free call: star rating is not possible). */
  lastPaid: number | null;
  media: MediaKind | null;
  requestId: string | null;
  callId: string | null;
  active: boolean;
  incoming: Incoming | null;
  prepError: { id: string; message: string } | null;
  freeRemaining: number | null;
  fsKnown: boolean; // the dispatch row was read, so fsLive is reliable
  fsLive: boolean; // Full Friendly Session call (known from the dispatch row the call already reads)
  fsRemaining: number | null; // seconds left of the fixed session
  muted: boolean;
  soundOff: boolean;
  speakerOn: boolean;
  cameraOff: boolean;
  remoteVideoReady: boolean;
  agoraUid: number | null;
  remoteUid: number | null;
  /** Admin-written text shown to BOTH people when this call is being recorded. Empty = not recorded. */
  recordingNotice: string;
  /** Guest: shown when nobody can take the session (all busy / nobody online / nobody answered). */
  busyNotice: BusyNotice | null;
}

export type BusyNotice = { text: string; offerAudio: boolean };

type OnlineRow = { is_busy: boolean; accepts_audio: boolean; accepts_video: boolean };
/** Pick the Guest-facing text. afterRing = the request already rang and nobody answered. */
export function busyNoticeFor(kind: MediaKind, list: OnlineRow[], afterRing: boolean): BusyNotice {
  if (list.length === 0) return { text: 'এখন কোনো শ্রোতা অনলাইনে নেই। একটু পরে আবার চেষ্টা করুন।', offerAudio: false };
  const freeA = list.some((l) => !l.is_busy && l.accepts_audio);
  const freeV = list.some((l) => !l.is_busy && l.accepts_video);
  if (kind === 'video') {
    if (freeA) return { text: 'ভিডিও সেশনের সকল শ্রোতা এখন ব্যস্ত আছেন। আপনি অডিও সেশনে চেষ্টা করুন।', offerAudio: true };
  } else if (afterRing || freeV) {
    return { text: 'অডিও সেশনের সকল শ্রোতা এখন ব্যস্ত আছেন। একটু অপেক্ষা করুন।', offerAudio: false };
  }
  return { text: 'সকল শ্রোতা এখন ব্যস্ত আছেন। একটু অপেক্ষা করে আবার চেষ্টা করুন।', offerAudio: false };
}

const initial: CallState = {
  busy: false, status: '', receipt: '', lastPeer: null, lastSession: null, lastPaid: null, media: null, requestId: null, callId: null, active: false, incoming: null,
  prepError: null, freeRemaining: null, fsKnown: false, fsLive: false, fsRemaining: null, muted: false, soundOff: false, speakerOn: false, cameraOff: false,
  remoteVideoReady: false, agoraUid: null, remoteUid: null, recordingNotice: '', busyNotice: null,
};

interface CallContextValue {
  state: CallState;
  rates: Partial<Record<MediaKind, number>>;
  startCall: (media: MediaKind, listenerId?: string, requireFree?: boolean, fsSession?: { id: string; guest_paisa: number; listener?: string }) => Promise<void>;
  cancelRequest: () => Promise<void>;
  dismissBusyNotice: () => void;
  respond: (accept: boolean) => Promise<void>;
  finish: (notify?: boolean, message?: string) => Promise<void>;
  toggleMute: () => void;
  toggleRemoteSound: () => void;
  toggleSpeaker: () => void;
  toggleCamera: () => void;
  switchCamera: () => void;
  /** Called after a call settles so screens can refresh wallet/presence. */
  onSettled: (fn: () => void) => () => void;
}

const CallContext = createContext<CallContextValue | null>(null);

export function useCall(): CallContextValue {
  const value = useContext(CallContext);
  if (!value) throw new Error('useCall must be used inside CallProvider');
  return value;
}

const RING_PATTERN = [0, 900, 700];

export function CallProvider({ children }: { children: ReactNode }) {
  const { supabase, profile, config } = useSignedIn();
  const userId = profile.id;
  const role = profile.role === 'b' ? 'listener' : 'caller';
  const [state, setStateRaw] = useState<CallState>(initial);
  const stateRef = useRef(state);
  const setState = useCallback((patch: Partial<CallState> | ((s: CallState) => Partial<CallState>)) => {
    setStateRaw((prev) => {
      const next = { ...prev, ...(typeof patch === 'function' ? patch(prev) : patch) };
      stateRef.current = next;
      return next;
    });
  }, []);
  const [rates, setRates] = useState<Partial<Record<MediaKind, number>>>({});
  const [listening, setListening] = useState(false);
  const peerRef = useRef<string | null>(null);
  const finishing = useRef(false);
  const preparing = useRef(false);
  /** True only for a normal random request (not a chosen listener, not a friendly session). */
  const randomReq = useRef(false);
  const agoraRef = useRef<AgoraSession | null>(null);
  const settledListeners = useRef(new Set<() => void>());

  const stopMedia = useCallback(() => {
    agoraRef.current?.leave();
    agoraRef.current = null;
    deactivateKeepAwake('opurnota-call');
  }, []);

  const finish = useCallback(async (notify = true, message = '') => {
    if (finishing.current) return;
    finishing.current = true;
    const { callId, requestId } = stateRef.current;
    const peerId = peerRef.current;
    stopMedia();
    peerRef.current = null;
    setState({
      active: false, callId: null, requestId: null, incoming: null, muted: false, cameraOff: false, soundOff: false,
      speakerOn: false, remoteVideoReady: false, freeRemaining: null, fsKnown: false, fsLive: false, fsRemaining: null, agoraUid: null, remoteUid: null, recordingNotice: '', busyNotice: null,
      status: message || 'সেশন শেষ হচ্ছে…',
    });
    try {
      if (callId && notify && peerId) {
        // A slow signaling request must not delay closing the call on the server.
        void (async () => {
          await supabase.from('call_signals').insert({
            call_id: callId, sender_id: userId, recipient_id: peerId, signal_type: 'hangup', payload: {},
          });
        })().catch(() => undefined);
      }
      const id = callId ?? (role === 'caller' ? requestId : null);
      if (id) {
        const args = { p_id: id, p_connected: Boolean(callId) };
        let { error } = await supabase.rpc('cash_end_call', args);
        if (error) ({ error } = await supabase.rpc('cash_end_call', args));
        if (error) throw error;
      }
      setState({ status: message || 'সেশন শেষ হয়েছে।', lastPeer: callId ? peerId : null });
      settledListeners.current.forEach((fn) => fn());
      if (callId) {
        const { data: settled } = await supabase.from('cash_dispatches').select('id,paid_seconds')
          .eq('call_id', callId).eq('state', 'closed').maybeSingle();
        if (settled) {
          const row = settled as { id: string; paid_seconds: number };
          setState({ lastSession: row.id, lastPaid: row.paid_seconds });
          if (role === 'caller' && row.paid_seconds === 0) {
            setState({ receipt: 'পেইড সময় ০ সেকেন্ড, চার্জ ৳০।' });
          } else {
            const { data: entry, error } = await supabase.from('cash_ledger').select('paisa')
              .eq('source', row.id).eq('user_id', userId).eq('kind', role === 'caller' ? 'charge' : 'earning').maybeSingle();
            if (!error) {
              const amount = taka(Math.abs(Number((entry as { paisa?: number } | null)?.paisa ?? 0)));
              setState({ receipt: role === 'caller' ? `পেইড সময় ${row.paid_seconds} সেকেন্ড · চার্জ ${amount}` : `এই সেশনের আয় ${amount}` });
            }
          }
        }
      }
    } catch {
      setState({ status: 'সার্ভারে সেশন শেষ হয়েছে কি না নিশ্চিত করা যায়নি।' });
    } finally {
      setState({ busy: false, media: null });
      finishing.current = false;
    }
  }, [supabase, userId, role, stopMedia, setState]);

  // Guest: live call rates (customer_paisa), refreshed on change.
  useEffect(() => {
    if (role !== 'caller') return;
    let alive = true;
    // A failed or empty read is tried again (3 s apart, 3 times); without rates the call buttons and chat call icons stay hidden.
    const load = (left = 3) => void supabase.from('cash_rates').select('media,customer_paisa').then(({ data, error }) => {
      if (!alive) return;
      if (data && data.length) setRates(Object.fromEntries((data as { media: MediaKind; customer_paisa: number }[]).map((r) => [r.media, Number(r.customer_paisa)])));
      else if ((error || !data?.length) && left > 1) setTimeout(() => load(left - 1), 3000);
    });
    load();
    const channel = supabase.channel('cash-rates').on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'cash_rates' }, () => load()).subscribe();
    return () => { alive = false; void supabase.removeChannel(channel); };
  }, [supabase, role]);

  // Listener: follow own presence. Offers are polled and last_seen pinged (live 25 s rule) only while online,
  // on every tab, so a listener who is "ready" in the app really can answer.
  useEffect(() => {
    if (role !== 'listener') return;
    const load = () => void supabase.from('presence').select('is_online').eq('user_id', userId).maybeSingle()
      .then(({ data }) => setListening(Boolean((data as { is_online?: boolean } | null)?.is_online)));
    load();
    const channel = supabase.channel('call-presence-' + userId).on('postgres_changes', {
      event: 'UPDATE', schema: 'public', table: 'presence', filter: 'user_id=eq.' + userId,
    }, ({ new: row }) => {
      const online = (row as { is_online?: boolean }).is_online;
      if (typeof online === 'boolean') setListening(online);
    }).subscribe();
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') load(); });
    return () => { sub.remove(); void supabase.removeChannel(channel); };
  }, [supabase, role, userId]);

  useEffect(() => {
    if (role !== 'listener' || !listening) return;
    const ping = () => {
      if (AppState.currentState !== 'active') return;
      void supabase.from('presence').update({ last_seen: new Date().toISOString() }).eq('user_id', userId).eq('is_online', true)
        .then(() => undefined, () => undefined);
    };
    ping();
    const timer = setInterval(ping, LIVE_CALL_TIMINGS.listenerPresencePingMs);
    return () => clearInterval(timer);
  }, [supabase, role, listening, userId]);

  // Listener: incoming offers while online and not in a call.
  useEffect(() => {
    if (role !== 'listener' || !listening || state.callId) return;
    let alive = true;
    const load = async () => {
      const { data } = await supabase.rpc('cash_incoming');
      if (!alive || !Array.isArray(data)) return;
      const next = (data[0] as Incoming | undefined) ?? null;
      setState((s) => (s.incoming?.dispatch_id === next?.dispatch_id ? {} : { incoming: next }));
    };
    const refresh = () => void load();
    const channel = supabase.channel('cash-offers-' + userId).on('postgres_changes', {
      event: '*', schema: 'public', table: 'cash_offers', filter: 'listener_id=eq.' + userId,
    }, refresh).subscribe(refresh);
    refresh();
    const timer = setInterval(refresh, 2500);
    return () => { alive = false; clearInterval(timer); void supabase.removeChannel(channel); };
  }, [supabase, role, listening, state.callId, userId, setState]);

  // Ring like a phone call while an incoming offer is shown in the app: phone ringtone + vibration
  // (native module), or vibration only where the module is missing.
  const ringing = role === 'listener' && Boolean(state.incoming) && !state.callId;
  useEffect(() => {
    if (!ringing) return;
    if (callNative) callNative.startRinging(); else Vibration.vibrate(RING_PATTERN, true);
    return () => { if (callNative) callNative.stopRinging(); else Vibration.cancel(); };
  }, [ringing]);

  // Push token: closed-app ringing (listener) and new-chat-message notifications (Guest and Listener).
  usePushRegistration(true);

  const onlineListeners = useCallback(async (): Promise<OnlineRow[] | null> => {
    try {
      let { data, error } = await supabase.rpc('safety_online_listeners_by_media');
      if (error) ({ data, error } = await supabase.rpc('online_listeners_by_media'));
      return !error && Array.isArray(data) ? (data as OnlineRow[]) : null;
    } catch { return null; }
  }, [supabase]);

  // Guest: wait for a listener to accept the request.
  useEffect(() => {
    const requestId = state.requestId;
    if (role !== 'caller' || !requestId || state.callId) return;
    let alive = true;
    const check = async () => {
      const { data } = await supabase.from('cash_dispatches').select('state,expires_at,call_id,listener_id').eq('id', requestId).maybeSingle();
      if (!alive || !data) return;
      const row = data as { state: string; expires_at: string; call_id: string | null; listener_id: string | null };
      if (row.state === 'connected' && row.call_id && row.listener_id) {
        peerRef.current = row.listener_id;
        setState({ callId: row.call_id, active: true, status: 'সেশন সংযোগ হচ্ছে…' });
      } else if (row.state === 'closed' || Date.parse(row.expires_at) <= Date.now()) {
        const kind = randomReq.current ? stateRef.current.media : null;
        void (async () => {
          await finish(false, 'কেউ সেশন গ্রহণ করেননি। আবার চেষ্টা করুন।');
          if (!kind) return;
          const list = await onlineListeners();
          if (list) setState({ busyNotice: busyNoticeFor(kind, list, true) });
        })();
      }
    };
    const refresh = () => void check();
    const channel = supabase.channel('cash-dispatch-' + requestId).on('postgres_changes', {
      event: 'UPDATE', schema: 'public', table: 'cash_dispatches', filter: 'id=eq.' + requestId,
    }, refresh).subscribe(refresh);
    refresh();
    const timer = setInterval(refresh, 1500);
    return () => { alive = false; clearInterval(timer); void supabase.removeChannel(channel); };
  }, [supabase, role, state.requestId, state.callId, finish, setState, onlineListeners]);

  const startCall = useCallback(async (kind: MediaKind, listenerId?: string, requireFree = false, fsSession?: { id: string; guest_paisa: number; listener?: string }) => {
    const expected = fsSession ? fsSession.guest_paisa : rates[kind];
    if (stateRef.current.busy || preparing.current || !expected) return;
    preparing.current = true;
    randomReq.current = !fsSession && !listenerId;
    setState({ busy: true, busyNotice: null, receipt: '', lastPeer: null, lastSession: null, lastPaid: null, media: kind, status: 'ক্যামেরা ও মাইক প্রস্তুত হচ্ছে…' });
    try {
      if (!fsSession && !listenerId) {
        // Nobody free for this session type: say so at once, no request, no charge, no free minute used.
        const list = await onlineListeners();
        if (list && !list.some((l) => !l.is_busy && (kind === 'audio' ? l.accepts_audio : l.accepts_video))) {
          setState({ busy: false, media: null, status: '', busyNotice: busyNoticeFor(kind, list, false) });
          return;
        }
      }
      if (!(await ensureCallPermissions(kind))) throw new Error(kind === 'video' ? 'ভিডিও সেশনের জন্য ক্যামেরা ও মাইকের অনুমতি দিন।' : 'সেশনের জন্য মাইকের অনুমতি দিন।');
      setState({ status: 'সেশন রিকোয়েস্ট পাঠানো হচ্ছে…' });
      const args = { p_media: kind, p_expected_paisa: expected };
      const { data, error } = await (fsSession ? (fsSession.listener ? supabase.rpc('fs_start_direct', { p_session: fsSession.id, p_expected_guest_paisa: fsSession.guest_paisa, p_listener: fsSession.listener }) : supabase.rpc('fs_start_session', { p_session: fsSession.id, p_expected_guest_paisa: fsSession.guest_paisa })) : requireFree ? supabase.rpc('guest_start_free_offer_call', { ...args, p_listener: listenerId ?? null }) : listenerId
        ? supabase.rpc('native_start_direct_call', { ...args, p_listener: listenerId })
        : supabase.rpc('cash_start_call', args));
      if (error || typeof data !== 'string') {
        if (error?.message.includes('rate changed')) {
          const { data: fresh } = await supabase.from('cash_rates').select('media,customer_paisa');
          if (fresh) setRates(Object.fromEntries((fresh as { media: MediaKind; customer_paisa: number }[]).map((r) => [r.media, Number(r.customer_paisa)])));
          throw new Error('সেশন ফি বদলেছে। নতুন ফি দেখে আবার চাপুন।');
        }
        if (fsSession && error?.message.includes('No listener available')) throw new Error(fsSession.listener ? 'এই শ্রোতা এখন সেশন নিতে পারবেন না। অন্য শ্রোতা বেছে নিন।' : 'এখন কোনো শ্রোতা অনলাইনে নেই।');
        if (fsSession && error?.message.includes('Call rate changed')) throw new Error('সেশনের দাম বদলেছে। আবার খুলে দেখুন।');
        if (requireFree && /Free offer ended|Insufficient/.test(error?.message ?? '')) throw new Error('ফ্রি অফার শেষ হয়েছে। সেশনের অনুরোধ পাঠানো হয়নি।');
        if (!fsSession && !listenerId && error?.message.includes('No listener available')) {
          // Random request, but the server found nobody to ring: same as nobody free.
          const list = await onlineListeners();
          setState({ busy: false, media: null, status: '', busyNotice: busyNoticeFor(kind, list ?? [], false) });
          return;
        }
        if (listenerId && error?.message.includes('No listener available')) throw new Error('শ্রোতা এখন সেশন নিতে পারবেন না।');
        throw new Error(error?.message.includes('Insufficient') ? 'ব্যালেন্স যথেষ্ট নয়।' : 'সেশন পাঠানো যায়নি। আবার চেষ্টা করুন।');
      }
      setState({ requestId: data, status: listenerId ? 'শ্রোতার কাছে সেশনের অনুরোধ পাঠানো হয়েছে…' : 'প্রস্তুত শ্রোতাদের কাছে রিকোয়েস্ট পাঠানো হয়েছে…' });
    } catch (err) {
      setState({ busy: false, media: null, status: sessionUserMessage(err instanceof Error ? err.message : '', 'সেশন শুরু হয়নি।') });
    } finally {
      preparing.current = false;
    }
  }, [supabase, rates, setState, onlineListeners]);

  const cancelRequest = useCallback(() => finish(false), [finish]);
  const dismissBusyNotice = useCallback(() => setState({ busyNotice: null, status: '' }), [setState]);

  const respond = useCallback(async (accept: boolean) => {
    const offer = stateRef.current.incoming;
    if (!offer || stateRef.current.busy || preparing.current) return;
    preparing.current = true;
    Vibration.cancel();
    callNative?.stopRinging();
    setState(accept ? { busy: true, receipt: '', prepError: null, lastPeer: null, lastSession: null, lastPaid: null } : { busy: true });
    let reserved = false;
    const token = accept ? randomId() : null;
    try {
      if (accept) {
        const reservation = await supabase.rpc('cash_reserve_call_answer', { p_dispatch: offer.dispatch_id, p_token: token });
        if (reservation.error) throw new Error('সেশন গ্রহণ করা যায়নি। আবার চেষ্টা করুন।');
        if (reservation.data === 'held') throw new Error('অন্য একজন সেশনটি গ্রহণ করছেন। সেশনটি খোলা থাকলে আবার চেষ্টা করুন।');
        if (reservation.data !== 'reserved') {
          setState((s) => ({
            incoming: s.incoming?.dispatch_id === offer.dispatch_id ? null : s.incoming, busy: false,
            status: reservation.data === 'taken' ? 'অন্য একজন সেশনটি গ্রহণ করেছেন।' : 'রিকোয়েস্টটি আর উপলব্ধ নেই।',
          }));
          return;
        }
        reserved = true;
        setState({ status: 'ক্যামেরা ও মাইক প্রস্তুত হচ্ছে…' });
        if (!(await ensureCallPermissions(offer.media))) {
          throw new Error(offer.media === 'video' ? 'ভিডিও সেশনের জন্য ক্যামেরা ও মাইকের অনুমতি দিন।' : 'সেশনের জন্য মাইকের অনুমতি দিন।');
        }
      }
      const { data, error } = accept
        ? await supabase.rpc('cash_confirm_call_answer', { p_dispatch: offer.dispatch_id, p_token: token })
        : await supabase.rpc('cash_answer_call', { p_dispatch: offer.dispatch_id, p_accept: false });
      if (accept && !error && typeof data === 'string') {
        peerRef.current = offer.caller_id;
        setState({ incoming: null, media: offer.media, callId: data, active: true, status: 'সেশন সংযোগ হচ্ছে…' });
      } else {
        setState({ incoming: null, busy: false, status: accept ? 'রিকোয়েস্টটি আর উপলব্ধ নেই।' : 'রিকোয়েস্ট বন্ধ করা হয়েছে।' });
      }
    } catch (err) {
      const message = sessionUserMessage(err instanceof Error ? err.message : '', 'সেশন গ্রহণ করা যায়নি।');
      setState({ busy: false, status: message, prepError: accept ? { id: offer.dispatch_id, message } : null });
    } finally {
      if (reserved) void supabase.rpc('cash_reserve_call_answer', { p_dispatch: offer.dispatch_id, p_token: token, p_release: true }).then(() => undefined, () => undefined);
      preparing.current = false;
    }
  }, [supabase, setState]);

  // Active call: media, server heartbeat and settlement watch.
  useEffect(() => {
    const call = state.callId;
    const media = state.media;
    if (!call || !state.active || !media) return;
    let stopped = false;
    const isStopped = () => stopped || finishing.current;
    let stoppedByServer = false;
    let deadline: number | null = null;
    let fsCall = false;
    let fsKnownSet = false;
    let warned = false;
    let checking = false;
    let heartbeat = 0;
    let nativeBeat = false;
    const callStart = Date.now();
    const setupDeadline = Date.now() + 35_000;
    let lostAt: number | null = null;
    let freeEnd: number | null = null;
    let connected = false;
    let audioLive = false;
    let videoLive = media !== 'video';
    let serverMedia = false;
    let pulling = false;
    const seen = new Set<string>();

    const getProvider = async (): Promise<ProviderResponse> => {
      // Native background refresh rotates the encrypted session without a React auth event.
      // Read Supabase storage at request time, never the stale session captured by the UI.
      const current = await supabase.auth.getSession();
      let access = current.data.session?.access_token;
      if (current.error || !access) throw new Error('লগইনের মেয়াদ শেষ হয়েছে। আবার লগইন করুন।');
      const request = (token: string) => fetch(`${config.apiBaseUrl}/api/agora`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action: 'token', callId: call }),
      });
      let response = await request(access);
      // The existing provider wraps an upstream expired-JWT 401 as 403. Retry once with
      // a refreshed session for either status; the server still checks call membership.
      if (response.status === 401 || response.status === 403) {
        const refreshed = await supabase.auth.refreshSession();
        access = refreshed.data.session?.access_token;
        if (refreshed.error || !access || isStopped()) throw new Error('লগইন যাচাই করা যায়নি। আবার চেষ্টা করুন।');
        response = await request(access);
      }
      if (!response.ok) throw new Error('সেশনের সংযোগ পাওয়া যায়নি। আবার চেষ্টা করুন।');
      return (await response.json()) as ProviderResponse;
    };

    const meter = async () => {
      if (isStopped() || checking || stoppedByServer) return;
      const now = Date.now();
      if (freeEnd !== null) setState({ freeRemaining: Math.max(0, Math.ceil((freeEnd - now) / 1000)) });
      const timedOut = deadline !== null && now >= deadline;
      if (fsCall && deadline !== null) setState({ fsLive: true, fsRemaining: Math.max(0, Math.ceil((deadline - now) / 1000)) });
      // Full Friendly Session only: warn 2 minutes before the fixed length ends it.
      if (fsCall && deadline !== null && !warned && deadline - now <= 120_000 && deadline - now > 0) { warned = true; setState({ status: 'আর ২ মিনিট বাকি। সেশন নিজে থেকে শেষ হবে।' }); }
      if ((deadline === null && now >= setupDeadline) || timedOut || (lostAt !== null && now - lostAt >= 8000)) {
        stoppedByServer = true;
        await finish(true, timedOut ? 'সেশনের সময়সীমা শেষ হয়েছে' : deadline === null ? 'সেশন সংযুক্ত হয়নি। আবার চেষ্টা করুন' : 'সংযোগ বিচ্ছিন্ন হয়েছে');
        return;
      }
      // First heartbeat waits for live remote media; afterwards keep it going while Agora is connected, so a remote track flapping (mute, camera off, video stall) does not stop it and get the call closed by the server.
      if (now - heartbeat < 2500 || !connected || (deadline === null && !serverMedia && (!audioLive || (!videoLive && now - callStart < 8000)))) return;
      checking = true;
      heartbeat = now;
      try {
        const { data, error } = await supabase.rpc('cash_confirm_call', { p_call: call });
        if (isStopped()) return;
        if (error) setState({ status: 'সেশনের সংযোগ যাচাই হচ্ছে…' });
        else if (typeof data === 'string' && Number.isFinite(Date.parse(data))) {
          deadline = Date.parse(data);
          // Server confirmed the call: let the phone's call service keep it alive when the screen locks.
          if (!nativeBeat) { nativeBeat = true; callNative?.setCallMediaActive(true, media === 'video', call); }
          setState({ status: 'সেশন সংযুক্ত হয়েছে' });
        }
      } finally {
        checking = false;
      }
    };

    const pull = async () => {
      if (isStopped() || pulling) return;
      pulling = true;
      try {
        const [signals, dispatch] = await Promise.all([
          supabase.from('call_signals').select('id,signal_type').eq('call_id', call).eq('recipient_id', userId)
            .eq('signal_type', 'hangup').limit(20),
          supabase.from('cash_dispatches').select('state,media_at,free_seconds,fs_session_id').eq('call_id', call).maybeSingle(),
        ]);
        if (isStopped()) return;
        const d = dispatch.data as { state: string; media_at: string | null; free_seconds: number; fs_session_id?: string | null } | null;
        if (d?.fs_session_id) fsCall = true;
        if (d && !fsKnownSet) { fsKnownSet = true; setState({ fsKnown: true, fsLive: Boolean(d.fs_session_id) }); }
        if (d?.state === 'closed') { await finish(false, 'সেশন শেষ হয়েছে।'); return; }
        // Server already saw the other side's live media: this side must beat too, even if its own remote-audio flag flapped, or the server closes the call after 30 s.
        if (d?.media_at) serverMedia = true;
        if (d?.media_at && freeEnd === null) {
          freeEnd = Date.parse(d.media_at) + d.free_seconds * 1000;
          setState({ freeRemaining: Math.max(0, Math.ceil((freeEnd - Date.now()) / 1000)) });
        }
        for (const row of (signals.data ?? []) as { id: string }[]) {
          if (seen.has(row.id)) continue;
          seen.add(row.id);
          await finish(false, 'অপর পক্ষ সেশন শেষ করেছেন।');
          return;
        }
      } catch {
        if (!isStopped()) setState({ status: 'সংযোগ ধীর। আবার চেষ্টা করা হচ্ছে…' });
      } finally {
        pulling = false;
      }
    };

    const channel = supabase.channel('call-signals-' + call)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'call_signals', filter: 'call_id=eq.' + call }, (payload) => {
        const row = payload.new as { id: string; recipient_id: string; signal_type: string };
        if (row.recipient_id === userId && row.signal_type === 'hangup' && !seen.has(row.id) && !isStopped()) {
          seen.add(row.id);
          void finish(false, 'অপর পক্ষ সেশন শেষ করেছেন।');
        }
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'cash_dispatches', filter: 'call_id=eq.' + call }, (payload) => {
        if ((payload.new as { state?: string }).state === 'closed' && !isStopped()) void finish(false, 'সেশন শেষ হয়েছে।');
      })
      .subscribe((s) => { if (s === 'SUBSCRIBED') void pull(); });
    const signalTimer = setInterval(() => void pull(), 1800);
    const meterTimer = setInterval(() => void meter(), 800);
    void pull();
    void activateKeepAwakeAsync('opurnota-call').catch(() => undefined);

    (async () => {
      try {
        const provider = await getProvider();
        if (isStopped()) return;
        if (provider.provider !== 'agora') {
          throw new Error('এই সেশনটি অ্যাপে সংযুক্ত করা যায়নি। ওয়েবসাইট থেকে সেশন শুরু করুন।');
        }
        let recordingRequested = false;
        const maybeRecord = async () => {
          const endpoint = process.env.EXPO_PUBLIC_CALL_RECORDER_URL?.trim().replace(/\/+$/, '');
          if (!endpoint || recordingRequested || !audioLive || !videoLive || isStopped()) return;
          recordingRequested = true;
          // Runs for the whole call, so an admin adding this person MID-call starts recording within seconds.
          let shown = false; let recording = false; let finished = false;
          const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
          while (!isStopped() && !finished) {
            const { data: info } = await supabase.rpc('call_rec_notice', { p_call: call });
            const notice = info as { enabled?: boolean; notice?: string } | null;
            const on = Boolean(notice?.enabled && /রেকর্ড|record/i.test(notice.notice ?? ''));
            if (on && !shown) {
              // Fixed "recording" label + admin text on screen first; only then confirm to the server.
              setState({ recordingNotice: notice!.notice! });
              shown = true;
              await sleep(2000);
              if (isStopped()) return;
              const { data: acked } = await supabase.rpc('call_rec_ack', { p_call: call });
              if (acked !== true) { shown = false; setState({ recordingNotice: '' }); }
            } else if (!on && shown) {
              // Switched Off / person removed mid-call: hide the label and drop the phone recording.
              setState({ recordingNotice: '' });
              if (recording) { session.stopRecording(); finished = true; }
              shown = false;
            } else if (on && shown && !recording) {
              const { data } = await supabase.auth.getSession();
              const token = data.session?.access_token;
              if (!token) return;
              const result = await fetch(endpoint + '/capture', {
                method: 'POST',
                headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
                body: JSON.stringify({ callId: call }),
              }).catch(() => null);
              const target = result?.ok ? await result.json().catch(() => null) as { id?: string | null } | null : null;
              if (target?.id && !isStopped()) {
                session.startRecording({ id: target.id, endpoint, token, slot: role === 'caller' ? 1 : 0 });
                recording = true;
              }
            }
            await sleep(shown && !recording ? 3000 : 8000);
          }
        };

        const session = new AgoraSession(
          { appId: provider.appId, token: provider.token, channel: call, uid: provider.uid, media },
          {
            onConnected: (isConnected) => {
              connected = isConnected;
              // The phone's call service beats only while Agora is really connected: stop on a drop, resume on reconnect.
              if (deadline !== null) {
                const want = isConnected;
                if (want !== nativeBeat) { nativeBeat = want; callNative?.setCallMediaActive(true, media === 'video', want ? call : null); }
              }
              if (isConnected) lostAt = null;
              else if (heartbeat > 0) {
                lostAt ??= Date.now();
                setState({ status: 'সংযোগ পুনরুদ্ধারের চেষ্টা হচ্ছে…' });
              }
            },
            onAudioRoute: route => { setState({ speakerOn: route === 3 || route === 4 }); },
            onRemoteAudio: (live) => { audioLive = live; if (live) { setState({ status: 'অডিও ও ভিডিও সংযোগ যাচাই হচ্ছে…' }); void meter(); void maybeRecord().catch(() => undefined); } },
            onRemoteVideo: (live) => { videoLive = live || media !== 'video'; setState({ remoteVideoReady: live }); if (live) { void meter(); void maybeRecord().catch(() => undefined); } },
            onRemoteLeft: (quit) => {
              audioLive = false;
              if (media === 'video') videoLive = false;
              if (quit && !isStopped()) void finish(false, 'অপর পক্ষ সেশন শেষ করেছেন।');
            },
            onTokenWillExpire: () => {
              void getProvider().then((next) => { if (next.provider === 'agora' && !isStopped()) agoraRef.current?.renewToken(next.token); }).catch(() => undefined);
            },
          },
        );
        agoraRef.current = session;
        session.join();
        setState({ agoraUid: provider.uid, remoteUid: session.remoteUid, speakerOn: media === 'video' });
      } catch (err) {
        if (!isStopped()) void finish(true, sessionUserMessage(err instanceof Error ? err.message : '', 'সেশন সংযুক্ত হয়নি।'));
      }
    })();

    return () => {
      stopped = true;
      clearInterval(signalTimer);
      clearInterval(meterTimer);
      void supabase.removeChannel(channel);
      stopMedia();
    };
  }, [state.callId, state.active, state.media, supabase, userId, role, config.apiBaseUrl, finish, stopMedia, setState]);

  useEffect(() => () => stopMedia(), [stopMedia]);

  // Answer/Decline tapped on the lock screen or notification while the app was closed.
  const pendingAction = useRef<{ dispatchId: string; action: 'answer' | 'decline'; at: number } | null>(null);
  useEffect(() => {
    if (role !== 'listener' || !callNative) return;
    const take = () => {
      const action = callNative?.takePendingAction();
      if (action) pendingAction.current = { ...action, at: Date.now() };
    };
    take();
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') take(); });
    return () => sub.remove();
  }, [role]);
  useEffect(() => {
    const p = pendingAction.current;
    if (!p || !state.incoming || state.busy) return;
    if (Date.now() - p.at > 45_000) { pendingAction.current = null; return; }
    if (state.incoming.dispatch_id !== p.dispatchId) return;
    pendingAction.current = null;
    void respond(p.action === 'answer');
  }, [state.incoming, state.busy, respond]);

  // Keep the session visible over the lock screen while it runs (like a phone call), then stop.
  useEffect(() => {
    if (!callNative) return;
    const on = Boolean(state.callId && state.active);
    callNative.setOverLockScreen(on);
  }, [state.callId, state.active]);

  const onSettled = useCallback((fn: () => void) => { settledListeners.current.add(fn); return () => { settledListeners.current.delete(fn); }; }, []);

  const value: CallContextValue = {
    state,
    rates,
    startCall,
    cancelRequest,
    dismissBusyNotice,
    respond,
    finish,
    toggleMute: () => { const next = !stateRef.current.muted; agoraRef.current?.setMuted(next); setState({ muted: next }); },
    toggleRemoteSound: () => { const next = !stateRef.current.soundOff; agoraRef.current?.setRemoteSoundOff(next); setState({ soundOff: next }); },
    toggleSpeaker: () => { const next = !stateRef.current.speakerOn; agoraRef.current?.setSpeaker(next); setState({ speakerOn: next }); },
    toggleCamera: () => { const next = !stateRef.current.cameraOff; agoraRef.current?.setCameraOff(next); setState({ cameraOff: next }); },
    switchCamera: () => agoraRef.current?.switchCamera(),
    onSettled,
  };

  return <CallContext.Provider value={value}>{children}</CallContext.Provider>;
}
