import { useCallback, useEffect, useRef, useState } from 'react';
import { callNative } from '@opurnota/call-native';
import { AgoraSession, ensureCallPermissions } from '@opurnota/native-ui/src/admin-kit';
import { supabase, TOKEN_URL } from './supabase';

export type CallPhase = 'idle' | 'ringing' | 'live' | 'done';
type Token = { appId: string; uid: number; channel: string; token: string };

/** Admin -> user free voice call. Same server path as the admin website (admin_call_request); the user rings like a phone call. */
export function useAdminCall(userId: string) {
  const [phase, setPhase] = useState<CallPhase>('idle');
  const [note, setNote] = useState('');
  const shareId = useRef<string | null>(null);
  const agora = useRef<AgoraSession | null>(null);
  const [connectedAt, setConnectedAt] = useState<number | null>(null);
  const [muted, setMutedState] = useState(false);
  const [speaker, setSpeakerState] = useState(false);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const fetchToken = useCallback(async (id: string): Promise<Token | null> => {
    const { data } = await supabase.auth.getSession();
    const res = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token ?? ''}` },
      body: JSON.stringify({ shareId: id }),
    }).catch(() => null);
    return res?.ok ? ((await res.json()) as Token) : null;
  }, []);

  const finish = useCallback((text: string) => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    agora.current?.leave();
    agora.current = null;
    shareId.current = null;
    setConnectedAt(null); setMutedState(false); setSpeakerState(false);
    try { callNative?.setCallMediaActive?.(false, false, null); } catch { /* ignore */ }
    setNote(text);
    setPhase('done');
  }, []);

  const join = useCallback(async (id: string) => {
    const t = await fetchToken(id);
    if (!t) { finish('সংযোগ করা যায়নি।'); return; }
    const session = new AgoraSession({ appId: t.appId, token: t.token, channel: t.channel, uid: t.uid, media: 'audio' }, {
      onConnected: () => undefined,
      onRemoteAudio: (live) => { if (live) setConnectedAt((prev) => prev ?? Date.now()); },
      onRemoteVideo: () => undefined,
      onRemoteLeft: () => { void Promise.resolve(supabase.rpc('admin_screen_share_end', { p_id: id })).catch(() => undefined); finish('ব্যবহারকারী কল শেষ করেছেন।'); },
      onTokenWillExpire: () => { void fetchToken(id).then((next) => { if (next) session.renewToken(next.token); }); },
    });
    agora.current = session;
    try {
      // Foreground service + wake lock: the call keeps running when the screen turns off or the app goes to the background.
      try { callNative?.setCallMediaActive?.(true, false, null); } catch { /* ignore */ }
      session.join(); setPhase('live');
    } catch { finish('কলে যোগ দেওয়া যায়নি।'); }
  }, [fetchToken, finish]);

  const poll = useCallback(async () => {
    const id = shareId.current;
    if (!id) return;
    const { data, error } = await supabase.rpc('admin_screen_share_status', { p_id: id });
    if (error) return;
    const status = (data as { status: string }).status;
    if (status === 'accepted' && !agora.current) await join(id);
    else if (status === 'declined') finish('ব্যবহারকারী কল ধরেননি।');
    else if (status === 'expired') finish('ব্যবহারকারী উত্তর দেননি।');
    else if (status !== 'requested' && status !== 'accepted') finish('কল শেষ।');
  }, [join, finish]);

  const start = useCallback(async () => {
    setNote('');
    if (!(await ensureCallPermissions('audio'))) { setNote('মাইক্রোফোনের অনুমতি দিন।'); return; }
    const { data, error } = await supabase.rpc('admin_call_request', { p_user: userId });
    if (error) {
      setNote(/user_in_session/.test(error.message) ? 'ব্যবহারকারী এখন পেইড কল বা সেশনে আছেন।'
        : /already_open/.test(error.message) ? 'এই ব্যবহারকারীর জন্য কল আগেই চলছে।' : 'কল করা যায়নি।');
      return;
    }
    shareId.current = (data as { id: string }).id;
    setPhase('ringing');
    timer.current = setInterval(() => { void poll(); }, 2000);
  }, [userId, poll]);

  const end = useCallback(async () => {
    const id = shareId.current;
    if (id) await supabase.rpc('admin_screen_share_end', { p_id: id });
    finish('কল শেষ।');
  }, [finish]);

  useEffect(() => () => {
    if (timer.current) clearInterval(timer.current);
    const id = shareId.current;
    if (id) void Promise.resolve(supabase.rpc('admin_screen_share_end', { p_id: id })).catch(() => undefined);
    try { callNative?.setCallMediaActive?.(false, false, null); } catch { /* ignore */ }
    agora.current?.leave();
  }, []);

  const toggleMute = useCallback(() => { setMutedState((m) => { agora.current?.setMuted(!m); return !m; }); }, []);
  const toggleSpeaker = useCallback(() => { setSpeakerState((v) => { agora.current?.setSpeaker(!v); return !v; }); }, []);
  return { phase, note, start, end, connectedAt, muted, speaker, toggleMute, toggleSpeaker };
}
