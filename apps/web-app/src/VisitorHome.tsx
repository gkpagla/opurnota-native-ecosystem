import { useEffect, useRef, useState } from 'react';
import { Image, Pressable, ScrollView, Text, View } from 'react-native';
import type { SupabaseClient } from '@supabase/supabase-js';
import { DAILY_FREE_SECONDS } from '@opurnota/shared-core';
import { useSignedIn } from '../../../packages/native-ui/src/auth';
import { useCall } from '../../../packages/native-ui/src/call/CallProvider';
import { BusyNoticeCard } from '../../../packages/native-ui/src/call/BusyNoticeCard';
import { useNav } from '../../../packages/native-ui/src/nav';
import { dhakaToday } from '../../../packages/native-ui/src/format';
import { askMedia, clockSkew, finishTap, inAppBrowser, mediaState, recordTap } from './device';
import { visitStep } from './visit';
import { diagText, releaseHeld } from './call-media';

const teal = '#0E8679';
const orange = '#F97316';
const ink = '#12302c';
const logo = require('../assets/icon.png') as number;

type Media = 'audio' | 'video';


/** Facebook / Instagram browsers cannot give the microphone: one tap tries Chrome (Android), with copy-link and menu help if that does not open. */
function InAppHelp() {
  const [tried, setTried] = useState(false);
  const [copied, setCopied] = useState(false);
  const open = () => {
    window.location.href = `intent://${window.location.host}${window.location.pathname}${window.location.search}#Intent;scheme=https;package=com.android.chrome;end`;
    setTimeout(() => { if (document.visibilityState === 'visible') setTried(true); }, 1600);
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(window.location.href); setCopied(true); } catch { setTried(true); }
  };
  return (
    <View style={{ backgroundColor: '#FFF4E5', borderRadius: 16, padding: 14, gap: 10, borderWidth: 1, borderColor: '#FBD38D' }}>
      <Text style={{ color: '#9A3412', fontWeight: '800', fontSize: 16 }}>এই ব্রাউজারে মাইক চালু করা যাচ্ছে না</Text>
      <Text style={{ color: '#7C2D12', lineHeight: 20 }}>কল করতে এই পাতাটি Chrome-এ খুলুন, তারপর কল করুন।</Text>
      <Pressable accessibilityRole="button" onPress={open} style={{ backgroundColor: orange, borderRadius: 16, minHeight: 68, paddingVertical: 18, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: '#fff', fontWeight: '900', fontSize: 22 }}>Chrome-এ খুলুন</Text>
      </Pressable>
      {tried || copied ? (
        <View style={{ gap: 8 }}>
          <Text style={{ color: '#7C2D12', lineHeight: 20 }}>খুলছে না? উপরের ⋮ (তিন ফোঁটা) মেনু চেপে "ব্রাউজারে খুলুন" বা "Chrome-এ খুলুন" বেছে নিন।</Text>
          <Pressable accessibilityRole="button" onPress={copy} style={{ borderColor: orange, borderWidth: 2, borderRadius: 12, paddingVertical: 11, alignItems: 'center' }}>
            <Text style={{ color: '#9A3412', fontWeight: '800' }}>{copied ? 'লিংক কপি হয়েছে, Chrome-এ পেস্ট করুন' : 'লিংক কপি করুন'}</Text>
          </Pressable>
        </View>
      ) : (
        <Pressable accessibilityRole="button" onPress={copy}><Text style={{ color: '#9A3412', textDecorationLine: 'underline', textAlign: 'center' }}>লিংক কপি করুন</Text></Pressable>
      )}
    </View>
  );
}

type Help = 'inapp' | 'blocked' | null;

/** Shown only while the browser's own Allow box is on screen: tells in Bengali which button to press. Pinned to the top, so the browser's box (bottom or middle) is never covered. */
function AskHelper({ media }: { media: Media }) {
  const video = media === 'video';
  const inApp = inAppBrowser();
  return (
    <View pointerEvents="none" style={{ position: 'absolute' as 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: 'rgba(10,25,22,0.45)', zIndex: 50 }}>
      <View style={{ margin: 12, backgroundColor: '#fff', borderRadius: 20, padding: 16, borderWidth: 3, borderColor: orange, gap: 8, maxWidth: 520, alignSelf: 'center', width: '96%' }}>
        <Text style={{ color: ink, fontSize: 21, fontWeight: '800', lineHeight: 28 }}>{video ? 'ক্যামেরা ও মাইক চালু করতে' : 'কথা বলতে'} নিচের বক্সে অনুমতি দিন</Text>
        <Text style={{ color: ink, fontSize: 14.5, lineHeight: 28 }}>
          নিচে <Text style={{ backgroundColor: '#16a34a', color: '#fff', fontWeight: '800' }}> Allow </Text> বা <Text style={{ backgroundColor: '#16a34a', color: '#fff', fontWeight: '800' }}> {inApp ? 'While using the app' : 'While visiting the site'} </Text> লেখা বাটনটি চাপুন
        </Text>
        <Text style={{ color: '#41605b', fontSize: 14.5, lineHeight: 21 }}>{video ? 'এতে শ্রোতা আপনাকে দেখতে ও আপনার কথা শুনতে পাবেন।' : 'এতে শ্রোতা আপনার কথা শুনতে পাবেন।'} শুধু কলের সময়ই এটি চালু থাকবে।</Text>
        <Text style={{ color: orange, fontSize: 30, fontWeight: '900', textAlign: 'center', lineHeight: 32 }}>⬇</Text>
      </View>
    </View>
  );
}

/** After a Block tap in an ordinary browser: how to switch it back on. (The Facebook browser gets the open-in-Chrome card instead.) */
function BlockHelp({ onRetry }: { onRetry: () => void }) {
  return (
    <View style={{ backgroundColor: '#fff', borderRadius: 20, padding: 18, gap: 8, borderWidth: 2, borderColor: '#FBD38D' }}>
      <Text style={{ color: '#9A3412', fontSize: 20, fontWeight: '800' }}>মাইক বন্ধ করা আছে</Text>
      <Text style={{ color: '#41605b', fontSize: 15, lineHeight: 22 }}>ভুল করে Block চাপলে চিন্তা নেই। আবার চালু করুন:</Text>
      <Text style={{ color: '#41605b', fontSize: 15, lineHeight: 23 }}>১. ঠিকানার পাশে তালা 🔒 (বা ⚙) চিহ্নে চাপুন</Text>
      <Text style={{ color: '#41605b', fontSize: 15, lineHeight: 23 }}>২. “Permissions” বা “অনুমতি” → “Microphone” বা “মাইক্রোফোন” → Allow বেছে নিন</Text>
      <Text style={{ color: '#41605b', fontSize: 15, lineHeight: 23 }}>৩. পাতাটি রিলোড করে আবার কল চাপুন</Text>
      <Pressable accessibilityRole="button" onPress={onRetry} style={{ backgroundColor: orange, borderRadius: 14, paddingVertical: 13, alignItems: 'center', marginTop: 4 }}>
        <Text style={{ color: '#fff', fontWeight: '800', fontSize: 16 }}>আবার চেষ্টা করুন</Text>
      </Pressable>
    </View>
  );
}

/** The visitor page itself. Pure view: no server calls (nothing is loaded or refreshed on a timer). */
function VisitorView({ notice, onAudioOffer, used, busy, status, receipt, help, ask, lastMedia, onCall, onRegister, onLogin, onLegal }: {
  notice?: { text: string; offerAudio: boolean } | null; onAudioOffer?: () => void;
  used: boolean; help?: Help; ask?: Media | null; lastMedia?: Media; busy: boolean; status: string; receipt?: string;
  onCall: (m: Media) => void; onRegister: () => void; onLogin: () => void; onLegal: (doc: 'terms' | 'privacy' | 'refund') => void;
}) {
  const CallBtn = ({ media }: { media: Media }) => {
    const audio = media === 'audio';
    const color = audio ? teal : orange;
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={audio ? 'অডিও কল শুরু করুন' : 'ভিডিও কল শুরু করুন'}
        disabled={busy} onPress={() => onCall(media)}
        style={{ backgroundColor: color, borderRadius: 20, paddingVertical: 20, paddingHorizontal: 16, alignItems: 'center', gap: 2, opacity: busy ? 0.55 : 1, shadowColor: color, shadowOpacity: 0.3, shadowRadius: 10, elevation: 4 }}>
        <Text style={{ color: '#fff', fontSize: 20, fontWeight: '900' }}>{audio ? '✆ অডিও কল' : '▶ ভিডিও কল'}</Text>
        <Text style={{ color: 'rgba(255,255,255,0.95)', fontSize: 14, fontWeight: '700' }}>১ মিনিট ফ্রি</Text>
      </Pressable>
    );
  };
  return (
    <View style={{ flex: 1, backgroundColor: '#EEF6F4' }}>
    <ScrollView style={{ flex: 1, backgroundColor: '#EEF6F4' }} contentContainerStyle={{ padding: 18, gap: 16, maxWidth: 520, width: '100%', alignSelf: 'center', paddingTop: 36, paddingBottom: 36 }}>
      <View style={{ alignItems: 'center', gap: 8 }}>
        <Image source={logo} accessibilityIgnoresInvertColors style={{ width: 84, height: 84, borderRadius: 22 }} />
        <Text style={{ color: teal, fontSize: 26, fontWeight: '900' }}>অপূর্ণতা</Text>
        <Text style={{ color: ink, fontSize: 21, fontWeight: '800', textAlign: 'center' }}>মন খুলে কথা বলুন</Text>
        <Text style={{ color: '#41605b', fontSize: 14, lineHeight: 21, textAlign: 'center' }}>নিরাপদ ও গোপনীয় পরিবেশে একজন শ্রোতার সাথে কথা বলুন। যিনি আগে ধরবেন তাঁর সাথেই সংযুক্ত হবেন।</Text>
      </View>

      {help === 'inapp' ? <InAppHelp /> : null}
      {help === 'blocked' ? <BlockHelp onRetry={() => onCall(lastMedia ?? 'audio')} /> : null}

      {used && !busy ? (
        <View style={{ backgroundColor: '#fff', borderRadius: 20, padding: 18, gap: 10, shadowColor: '#000', shadowOpacity: 0.07, shadowRadius: 8, elevation: 2 }}>
          <Text style={{ fontSize: 40, textAlign: 'center' }}>✅</Text>
          <Text style={{ color: ink, fontSize: 19, fontWeight: '800', textAlign: 'center' }}>আপনার ফ্রি ১ মিনিট শেষ</Text>
          <Text style={{ color: '#41605b', textAlign: 'center', lineHeight: 21 }}>আবার কথা বলতে রেজিস্ট্রেশন করুন। রেজিস্ট্রেশনের পর টাকা যোগ করে কল করতে পারবেন। আগামীকাল থেকে প্রতিদিন নিয়ম অনুযায়ী ফ্রি সময় পাবেন।</Text>
          <Pressable accessibilityRole="button" onPress={onRegister} style={{ backgroundColor: orange, borderRadius: 14, paddingVertical: 16, alignItems: 'center' }}>
            <Text style={{ color: '#fff', fontWeight: '900', fontSize: 17 }}>রেজিস্ট্রেশন করে আবার কথা বলুন</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={onLogin} style={{ borderColor: teal, borderWidth: 2, borderRadius: 14, paddingVertical: 14, alignItems: 'center' }}>
            <Text style={{ color: teal, fontWeight: '800', fontSize: 16, textAlign: 'center', paddingHorizontal: 12 }}>আগে থেকে অ্যাকাউন্ট আছে? লগইন করুন</Text>
          </Pressable>
        </View>
      ) : (
        <View style={{ gap: 12 }}>
          <CallBtn media="audio" />
          <CallBtn media="video" />
          <Text style={{ color: '#41605b', fontSize: 12.5, textAlign: 'center' }}>শুধু ১৮+ দের জন্য</Text>
        </View>
      )}

      <BusyNoticeCard busyNotice={notice ?? null} busy={busy} onAudio={() => onAudioOffer?.()} />
      {status && !notice ? <Text style={{ color: ink, textAlign: 'center', fontWeight: '700' }}>{status}</Text> : null}
      {receipt ? <Text style={{ color: '#41605b', textAlign: 'center' }}>{receipt}</Text> : null}

      {!used ? (
        <View style={{ alignItems: 'center', gap: 6 }}>
          <Pressable accessibilityRole="button" onPress={onLogin}><Text style={{ color: teal, fontWeight: '800' }}>অ্যাকাউন্ট আছে? লগইন করুন</Text></Pressable>
          <Pressable accessibilityRole="button" onPress={onRegister}><Text style={{ color: '#41605b', textDecorationLine: 'underline' }}>নতুন রেজিস্ট্রেশন</Text></Pressable>
        </View>
      ) : null}

      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 16, flexWrap: 'wrap', marginTop: 4 }}>
        {([['terms', 'শর্তাবলি'], ['privacy', 'গোপনীয়তা নীতি'], ['refund', 'টাকা ফেরত নীতি']] as const).map(([k, l]) => (
          <Pressable key={k} accessibilityRole="link" onPress={() => onLegal(k)}><Text style={{ color: '#6b8580', fontSize: 12.5, textDecorationLine: 'underline' }}>{l}</Text></Pressable>
        ))}
      </View>
    </ScrollView>
    {ask ? <AskHelper media={ask} /> : null}
    </View>
  );
}

/**
 * Before the visitor taps a call button there is NO account and NO server call from this page.
 * The account is created (App.tsx) only when a call button is tapped.
 */
export function VisitorLanding({ busy, error, help, ask, lastMedia, onCall, onRegister, onLogin }: {
  busy: boolean; error: string; help?: Help; ask?: Media | null; lastMedia?: Media; onCall: (m: Media) => void; onRegister: () => void; onLogin: () => void;
}) {
  return <VisitorView used={false} help={help} ask={ask} lastMedia={lastMedia} busy={busy} status={busy ? 'কল প্রস্তুত হচ্ছে…' : error} onCall={onCall} onRegister={onRegister} onLogin={onLogin}
    onLegal={(doc) => { window.location.href = '/' + doc; }} />;
}


/** Short code for how a call ended, from the message the shared call code leaves behind. */
function endCode(message: string): string {
  if (message.includes('অপর পক্ষ')) return 'remote';
  if (message.includes('পাওয়া যায়নি')) return 'join_failed';
  if (message.includes('সময়সীমা')) return 'deadline';
  if (message.includes('বিচ্ছিন্ন')) return 'lost';
  if (message.includes('কেউ সেশন গ্রহণ করেননি')) return 'nobody';
  if (message.includes('সংযুক্ত হয়নি')) return 'setup_timeout';
  if (message.includes('শেষ হয়েছে')) return 'closed';
  return 'other';
}

/**
 * Visitor calls only: keeps a short in-memory trail of what the call screen went through (status changes, page hidden/visible, network on/off),
 * and when the call settles sends ONE small report (how it ended + the trail) so the admin page can show why a call was cut.
 * No timer and no polling; one write per visitor call. The call code itself is not touched.
 */
function useCallTrail(supabase: SupabaseClient, state: { busy: boolean; active: boolean; status: string; callId: string | null }, onSettled: (fn: () => void) => () => void) {
  const trail = useRef<string[]>([]);
  const t0 = useRef(0);
  const callId = useRef<string | null>(null);
  const last = useRef('');
  const mark = (what: string) => {
    if (!t0.current) { t0.current = Date.now(); trail.current.push(`0|clock ${clockSkew() ?? '?'}s`); }
    if (trail.current.length < 40) trail.current.push(`${Math.round((Date.now() - t0.current) / 100) / 10}|${what}`);
  };
  if (state.callId) callId.current = state.callId;
  const key = `${state.busy ? 'b' : ''}${state.active ? 'a' : ''}|${state.status}`;
  if ((state.busy || state.active) && key !== last.current) { last.current = key; mark(`${state.busy ? 'b' : ''}${state.active ? 'a' : ''} ${[...state.status].slice(0, 20).join('')}`); }
  const statusNow = useRef('');
  statusNow.current = state.status;

  useEffect(() => {
    const note = (w: string) => () => { if (t0.current) mark(w); };
    const hide = note('page-hidden'), show = note('page-visible'), off = note('net-off'), on = note('net-on'), pagehide = note('pagehide');
    const vis = () => (document.visibilityState === 'hidden' ? hide() : show());
    document.addEventListener('visibilitychange', vis);
    window.addEventListener('offline', off); window.addEventListener('online', on); window.addEventListener('pagehide', pagehide);
    return () => { document.removeEventListener('visibilitychange', vis); window.removeEventListener('offline', off); window.removeEventListener('online', on); window.removeEventListener('pagehide', pagehide); };
  }, []);

  useEffect(() => onSettled(() => {
    releaseHeld();
    // Wait a moment so the final message is on screen state, then report once.
    setTimeout(() => { void (async () => {
      if (!t0.current) return;
      const message = statusNow.current;
      let code = endCode(message);
      try {
        if (code === 'remote' && callId.current) {
          const { count } = await supabase.from('call_signals').select('id', { count: 'exact', head: true }).eq('call_id', callId.current).eq('signal_type', 'hangup');
          code = count && count > 0 ? 'remote_signal' : 'remote_quit';
        }
        trail.current.push(`end|${diagText()} clock_now=${clockSkew() ?? '?'}s`);
        await supabase.rpc('web_visitor_call_end', { p_end: code, p_trail: trail.current.join(' ; ') });
      } catch { /* diagnostics only */ }
      trail.current = []; t0.current = 0; callId.current = null; last.current = '';
    })(); }, 400);
  }), [onSettled, supabase]);
}

/**
 * The visitor page once the throw-away account exists (also for a visitor who comes back in the same browser).
 * Loads the free-minute state ONCE and again when a call ends. No timers. `takeAutoStart` returns the call the visitor tapped on the landing page.
 */
export function VisitorHome({ onRegister, onLogin, takeAutoStart }: { onRegister: () => void; onLogin: () => void; takeAutoStart: () => Media | undefined }) {
  const { supabase, profile } = useSignedIn();
  const nav = useNav();
  const { state, rates, startCall, onSettled } = useCall();
  const [freeUsed, setFreeUsed] = useState<number | null>(null);
  const pending = useRef<Media | undefined>(takeAutoStart());
  const [starting, setStarting] = useState(pending.current !== undefined);
  const [denied, setDenied] = useState('');
  const [help, setHelp] = useState<Help>(null);
  const [ask, setAsk] = useState<Media | null>(null);
  const [lastMedia, setLastMedia] = useState<Media>('audio');

  // Never leave the page stuck on "preparing" if the rates do not load.
  useEffect(() => { const t = setTimeout(() => setStarting(false), 15000); return () => clearTimeout(t); }, []);

  const loadFree = async () => {
    const { data, error } = await supabase.from('daily_free_usage').select('used_seconds')
      .eq('user_id', profile.id).eq('usage_date', dhakaToday()).maybeSingle();
    if (!error) setFreeUsed(Number((data as { used_seconds?: number } | null)?.used_seconds ?? 0));
  };
  useEffect(() => { void loadFree(); }, [supabase, profile.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => onSettled(() => { void loadFree(); }), [onSettled]); // eslint-disable-line react-hooks/exhaustive-deps

  useCallTrail(supabase, state, onSettled);
  // For the visit report: the call really running (the server saw the media) and its end.
  const ran = useRef(false);
  useEffect(() => {
    if (state.active && state.freeRemaining !== null && !ran.current) { ran.current = true; visitStep('connected', 'call'); }
    if (!state.active && ran.current) { ran.current = false; visitStep('call_end', 'after_call'); }
  }, [state.active, state.freeRemaining]);

  const used = freeUsed !== null && freeUsed >= DAILY_FREE_SECONDS;
  const inCall = state.busy || state.active || Boolean(state.incoming);

  // The call the visitor asked for on the landing page starts by itself as soon as the rates are known (the server decides about the free minute;
  // the landing step already stopped the call when this phone's free minute was used). The microphone was allowed on the landing tap.
  useEffect(() => {
    const m = pending.current;
    if (!m || !rates[m]) return;
    pending.current = undefined;
    void startCall(m, undefined, false).finally(() => setStarting(false));
  }, [rates, startCall]);

  // A returning visitor taps a button here: ask the browser first (inside the tap), then send the request.
  const call = async (m: Media) => {
    setDenied(''); setHelp(null); setLastMedia(m);
    // This tap is counted at the tap too (same as on the landing page).
    visitStep(m, 'mic');
    const t0 = Date.now();
    const tap = recordTap(supabase, m);
    const before = mediaState(m);
    const r = await askMedia(m, () => setAsk(m));
    const took = Date.now() - t0;
    setAsk(null);
    if (r !== 'ok') {
      const st = await before;
      void tap.then((id) => finishTap(supabase, id, r === 'missing' ? 'mic_missing' : st === 'denied' ? 'mic_denied_before' : took < 800 ? 'mic_instant' : 'mic_blocked', took));
      visitStep('mic_fail', 'landing');
      setHelp(inAppBrowser() || (took < 800 && st !== 'denied') ? 'inapp' : st === 'denied' ? 'blocked' : null);
      setDenied('কলের জন্য মাইকের অনুমতি দিন (ব্রাউজারের অনুমতি চালু করে আবার চাপুন)।');
      return;
    }
    void tap.then((id) => finishTap(supabase, id, 'call', took));
    visitStep('mic_ok', 'call');
    void startCall(m, undefined, false);
  };

  return <VisitorView notice={!inCall ? state.busyNotice : null} onAudioOffer={() => void call('audio')} used={used && !starting} help={help} ask={ask} lastMedia={lastMedia} busy={inCall || starting} status={starting && !inCall ? 'কল প্রস্তুত হচ্ছে…' : denied || (!inCall ? state.status : '')} receipt={!inCall ? state.receipt : ''}
    onCall={(m) => void call(m)} onRegister={onRegister} onLogin={onLogin}
    onLegal={(doc) => nav.push({ name: 'policy', doc })} />;
}
