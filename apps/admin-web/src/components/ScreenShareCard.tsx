'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { getSupabase } from '@/src/lib/supabase';
import { Button, Card, Notice } from '@/src/ui/primitives';

type Phase = 'idle' | 'waiting' | 'live' | 'done';
const MESSAGES: Record<string, string> = {
  declined: 'User declined the request.',
  expired: 'The request expired (user did not accept within 2 minutes).',
  ended: 'Screen share ended.',
};

/** Support screen share with two-way voice. The user must Accept first; nothing is recorded. */
export function ScreenShareCard({ userId, kind = 'screen' }: { userId: string; kind?: 'screen' | 'call' }) {
  const call = kind === 'call';
  const [phase, setPhase] = useState<Phase>('idle');
  const [note, setNote] = useState<{ tone: 'ok' | 'warn' | 'danger'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const shareId = useRef<string | null>(null);
  // Screen share can be switched off (Maintenance page). The audio call card is never hidden. Unknown = shown.
  const [shareOff, setShareOff] = useState(false);
  useEffect(() => {
    if (call) return;
    void Promise.resolve(getSupabase().rpc('admin_screen_share_enabled', { p_enabled: null })).then(({ data, error }) => { if (!error && data === false) setShareOff(true); });
  }, [call]);
  const video = useRef<HTMLDivElement>(null);
  const client = useRef<import('agora-rtc-sdk-ng').IAgoraRTCClient | null>(null);
  const mic = useRef<import('agora-rtc-sdk-ng').IMicrophoneAudioTrack | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopMedia = useCallback(async () => {
    mic.current?.close(); mic.current = null;
    const c = client.current; client.current = null;
    if (c) { try { await c.leave(); } catch { /* already left */ } }
    if (video.current) video.current.innerHTML = '';
  }, []);

  const finish = useCallback(async (text: string, tone: 'ok' | 'warn' = 'warn') => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    await stopMedia();
    shareId.current = null;
    setPhase('done');
    setNote({ tone, text });
  }, [stopMedia]);

  async function join(id: string) {
    const { data } = await getSupabase().auth.getSession();
    const jwt = data.session?.access_token;
    const response = await fetch('/api/screen-share-token', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt}` },
      body: JSON.stringify({ shareId: id }),
    });
    if (!response.ok) throw new Error('token');
    const t = (await response.json()) as { appId: string; uid: number; channel: string; token: string };
    const fresh = async () => {
      const again = await getSupabase().auth.getSession();
      const r = await fetch('/api/screen-share-token', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${again.data.session?.access_token}` },
        body: JSON.stringify({ shareId: id }),
      });
      return r.ok ? ((await r.json()) as { token: string }).token : null;
    };
    const AgoraRTC = (await import('agora-rtc-sdk-ng')).default;
    AgoraRTC.setLogLevel(4);
    const c = AgoraRTC.createClient({ mode: 'rtc', codec: 'vp8' });
    client.current = c;
    c.on('user-published', async (user, kind) => {
      await c.subscribe(user, kind);
      if (kind === 'video' && video.current) user.videoTrack?.play(video.current);
      if (kind === 'audio') user.audioTrack?.play();
    });
    // No time limit: renew the 30-minute token before it expires while the share is open.
    c.on('token-privilege-will-expire', () => { void fresh().then((next) => { if (next) void c.renewToken(next); }); });
    await c.join(t.appId, t.channel, t.token, t.uid);
    try {
      mic.current = await AgoraRTC.createMicrophoneAudioTrack();
      await c.publish(mic.current);
    } catch { setNote({ tone: 'warn', text: 'Microphone not available. You can see the screen but the user cannot hear you.' }); }
    setPhase('live');
  }

  async function poll() {
    const id = shareId.current;
    if (!id) return;
    const { data, error } = await getSupabase().rpc('admin_screen_share_status', { p_id: id });
    if (error) return;
    const s = data as { status: string };
    if (s.status === 'accepted' && !client.current) {
      try { await join(id); } catch { await finish('Could not connect. Try again.'); }
    } else if (s.status !== 'requested' && s.status !== 'accepted') {
      await finish(MESSAGES[s.status] ?? 'Screen share ended.');
    }
  }

  async function start() {
    setBusy(true); setNote(null);
    const { data, error } = await getSupabase().rpc(call ? 'admin_call_request' : 'admin_screen_share_request', { p_user: userId });
    setBusy(false);
    if (error) {
      setNote({ tone: 'danger', text: /user_in_session/.test(error.message) ? 'User is in a call or booked session right now.'
        : /already_open/.test(error.message) ? 'A request is already open for this user.'
        : /screen_share_off/.test(error.message) ? 'Screen share is switched off.' : 'Could not send the request.' });
      return;
    }
    shareId.current = (data as { id: string }).id;
    setPhase('waiting');
    timer.current = setInterval(() => { void poll(); }, 2000);
  }

  async function stop() {
    const id = shareId.current;
    if (id) await getSupabase().rpc('admin_screen_share_end', { p_id: id });
    await finish('Screen share ended.', 'ok');
  }

  useEffect(() => () => {
    if (timer.current) clearInterval(timer.current);
    const id = shareId.current;
    if (id) void getSupabase().rpc('admin_screen_share_end', { p_id: id });
    void stopMedia();
  }, [stopMedia]);

  if (!call && shareOff && phase !== 'live' && phase !== 'waiting') return null;
  return (
    <Card className="mt-4">
      <h2 className="text-sm font-bold">{call ? 'Call user (free audio)' : 'Screen share (with voice)'}</h2>
      <p className="mt-1 text-xs text-ink-soft">
        {call ? 'Rings on the user phone like a normal call. Free: no wallet or earnings change. Not possible while the user is in a paid call or session.' : 'The user must accept in the app. They see a clear banner and can stop any time. Both sides can talk. Nothing is recorded.'}
      </p>
      {note && <div className="mt-2"><Notice tone={note.tone}>{note.text}</Notice></div>}
      {(phase === 'idle' || phase === 'done') && (
        <Button className="mt-3" disabled={busy} onClick={() => void start()}>{call ? 'Call now' : 'Send screen share request'}</Button>
      )}
      {phase === 'waiting' && (
        <div className="mt-3 flex items-center gap-3">
          <p role="status" className="text-sm">{call ? 'Ringing…' : 'Waiting for the user to accept…'}</p>
          <Button onClick={() => void stop()}>Cancel</Button>
        </div>
      )}
      {phase === 'live' && (
        <div className="mt-3">
          <Button onClick={() => void stop()}>{call ? 'End call' : 'End screen share'}</Button>
        </div>
      )}
      <div ref={video} className={phase === 'live' ? 'mt-3 aspect-[9/16] max-h-[70vh] w-full max-w-sm overflow-hidden rounded-xl bg-black' : 'hidden'} />
    </Card>
  );
}
