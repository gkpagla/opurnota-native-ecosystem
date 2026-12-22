import { useCallback, useEffect, useRef, useState } from 'react';
import { ChannelProfileType, ClientRoleType, createAgoraRtcEngine, type IRtcEngine } from 'react-native-agora';
import { ensureCallPermissions } from '@opurnota/native-ui/src/admin-kit';
import { supabase, TOKEN_URL } from './supabase';

export type SharePhase = 'idle' | 'waiting' | 'live' | 'done';
type Token = { appId: string; uid: number; channel: string; token: string };

/**
 * Admin views the user's shared screen (two-way voice). Same server path as the admin website
 * (admin_screen_share_request/status/end + the live token route). View only: the admin publishes
 * the microphone, never a camera. Own engine here; the shared call code used by Guest/Listener is not touched.
 */
export function useScreenShare(userId: string) {
  const [phase, setPhase] = useState<SharePhase>('idle');
  const [note, setNote] = useState('');
  const [remoteUid, setRemoteUid] = useState<number | null>(null);
  const shareId = useRef<string | null>(null);
  const engine = useRef<IRtcEngine | null>(null);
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
    const e = engine.current; engine.current = null;
    if (e) { try { e.leaveChannel(); e.release(); } catch { /* already released */ } }
    shareId.current = null;
    setRemoteUid(null);
    setNote(text);
    setPhase('done');
  }, []);

  const join = useCallback(async (id: string) => {
    const t = await fetchToken(id);
    if (!t) { finish('সংযোগ করা যায়নি।'); return; }
    try {
      const e = createAgoraRtcEngine();
      engine.current = e;
      e.initialize({ appId: t.appId, channelProfile: ChannelProfileType.ChannelProfileCommunication });
      const peer = t.uid === 1 ? 2 : 1;
      e.registerEventHandler({
        onUserJoined: (_c, uid) => { if (uid === peer) setRemoteUid(uid); },
        onUserOffline: (_c, uid) => { if (uid === peer) setRemoteUid(null); },
        onTokenPrivilegeWillExpire: () => { void fetchToken(id).then((next) => { if (next) e.renewToken(next.token); }); },
      });
      e.enableAudio();
      e.enableVideo();
      const r = e.joinChannel(t.token, t.channel, t.uid, {
        clientRoleType: ClientRoleType.ClientRoleBroadcaster,
        channelProfile: ChannelProfileType.ChannelProfileCommunication,
        publishMicrophoneTrack: true, publishCameraTrack: false, autoSubscribeAudio: true, autoSubscribeVideo: true,
      });
      if (r < 0) throw new Error('join');
      setPhase('live');
    } catch { finish('স্ক্রিন শেয়ারে যোগ দেওয়া যায়নি।'); }
  }, [fetchToken, finish]);

  const poll = useCallback(async () => {
    const id = shareId.current;
    if (!id) return;
    const { data, error } = await supabase.rpc('admin_screen_share_status', { p_id: id });
    if (error) return;
    const status = (data as { status: string }).status;
    if (status === 'accepted' && !engine.current) await join(id);
    else if (status === 'declined') finish('ব্যবহারকারী রাজি হননি।');
    else if (status === 'expired') finish('ব্যবহারকারী ২ মিনিটে উত্তর দেননি।');
    else if (status !== 'requested' && status !== 'accepted') finish('স্ক্রিন শেয়ার শেষ।');
  }, [join, finish]);

  const start = useCallback(async () => {
    setNote('');
    if (!(await ensureCallPermissions('audio'))) { setNote('মাইক্রোফোনের অনুমতি দিন।'); return; }
    const { data, error } = await supabase.rpc('admin_screen_share_request', { p_user: userId });
    if (error) {
      setNote(/user_in_session/.test(error.message) ? 'ব্যবহারকারী এখন কল বা সেশনে আছেন।'
        : /already_open/.test(error.message) ? 'এই ব্যবহারকারীর জন্য রিকুয়েস্ট আগেই খোলা আছে।' : 'রিকুয়েস্ট পাঠানো যায়নি।');
      return;
    }
    shareId.current = (data as { id: string }).id;
    setPhase('waiting');
    timer.current = setInterval(() => { void poll(); }, 2000);
  }, [userId, poll]);

  const end = useCallback(async () => {
    const id = shareId.current;
    if (id) await supabase.rpc('admin_screen_share_end', { p_id: id });
    finish('স্ক্রিন শেয়ার শেষ।');
  }, [finish]);

  useEffect(() => () => {
    if (timer.current) clearInterval(timer.current);
    const id = shareId.current;
    if (id) void supabase.rpc('admin_screen_share_end', { p_id: id });
    const e = engine.current; engine.current = null;
    if (e) { try { e.leaveChannel(); e.release(); } catch { /* already released */ } }
  }, []);

  return { phase, note, remoteUid, start, end };
}
