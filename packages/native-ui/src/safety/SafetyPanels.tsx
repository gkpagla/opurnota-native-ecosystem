import { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import {
  REPORT_CATEGORIES, REPORT_CATEGORY_LABELS, SAFETY_RULES, validateRating, validateReport,
  type ReportCategory, type SafetyRole, type SessionKind,
} from '@opurnota/shared-core';
import { useSignedIn } from '../auth';
import { formatDate, formatDateTime } from '../format';
import { colors } from '../theme';
import { Banner, Button, Card, Chip, ChipRow, Field, H2, P } from '../ui';
import { BLOCK_REASON_CHOICES, safetyApi, type BlockReasonCode, type RateableSessionRow } from './api';
import { chatApi } from '../chat/api';
import { useChatOn } from '../chat/ChatScreens';

/**
 * Safety UI pieces for the Guest and Listener apps. Screens place them where they fit:
 * - RateSessionCard: after a session ends (Guest) and in History for unrated sessions.
 * - ReportBlockCard: on a Listener profile (Guest) and on a call/booking history item (both).
 * - BlockedList: in Profile → "ব্লক করা তালিকা".
 */

function Stars({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', gap: 6 }}>
      {Array.from({ length: SAFETY_RULES.maxStars }, (_, i) => i + 1).map((n) => (
        <Pressable key={n} accessibilityRole="radio" accessibilityLabel={`${n} স্টার`} accessibilityState={{ checked: value === n }} onPress={() => onChange(n)} hitSlop={6}>
          <Text style={{ fontSize: 32, color: n <= value ? colors.amber : colors.border }}>★</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function RateSessionCard({ session, onDone }: { session: RateableSessionRow; onDone?: () => void }) {
  const { supabase } = useSignedIn();
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function submit() {
    const check = validateRating({ stars, comment });
    if (!check.ok) { setError(check.error); return; }
    setBusy(true); setError(null);
    try {
      await safetyApi.rateSession(supabase, session.session_kind, session.session_id, stars, comment.trim() || null);
      setDone(true);
      onDone?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (done) return <Banner tone="success" text="ধন্যবাদ! আপনার রেটিং জমা হয়েছে।" />;
  return (
    <Card>
      <H2>{session.listener_nickname}-এর সাথে সেশন কেমন ছিল?</H2>
      <P soft small>{formatDateTime(session.ended_at)} · ৭ দিনের মধ্যে একবার রেটিং দেওয়া যায়।</P>
      <Stars value={stars} onChange={setStars} />
      <Field label="মন্তব্য (ঐচ্ছিক, শুধু অ্যাডমিন দেখবেন)" value={comment} onChangeText={setComment} maxLength={SAFETY_RULES.maxCommentLength} multiline />
      {error && <Banner text={error} />}
      <Button label="রেটিং দিন" onPress={() => void submit()} busy={busy} disabled={stars === 0} />
    </Card>
  );
}

/** Lists the Guest's sessions that still need a rating (History / after-call). */
export function PendingRatings() {
  const { supabase, profile } = useSignedIn();
  const [rows, setRows] = useState<RateableSessionRow[]>([]);
  const load = useCallback(async () => {
    try { setRows(await safetyApi.rateableSessions(supabase)); } catch { setRows([]); }
  }, [supabase]);
  useEffect(() => { if (profile.role === 'a') void load(); }, [load, profile.role]);
  if (profile.role !== 'a' || rows.length === 0) return null;
  return <View style={{ gap: 12 }}>{rows.map((r) => <RateSessionCard key={r.session_id} session={r} />)}</View>;
}

export function ReportBlockCard({ user, session, onBlocked }: {
  user: { id: string; nickname: string; role: SafetyRole };
  session?: { kind: SessionKind; id: string } | null;
  onBlocked?: () => void;
}) {
  const { supabase, profile } = useSignedIn();
  const [mode, setMode] = useState<'idle' | 'report' | 'block'>('idle');
  const [category, setCategory] = useState<ReportCategory | null>(null);
  const [details, setDetails] = useState('');
  const [alsoBlock, setAlsoBlock] = useState(true);
  const chatOn = useChatOn();
  // Three separate blocks: audio call, video call, chat. A report with "also block" blocks both calls.
  const [blkAudio, setBlkAudio] = useState(true);
  const [blkVideo, setBlkVideo] = useState(true);
  const [blkChat, setBlkChat] = useState(false);
  const [reasonCode, setReasonCode] = useState<BlockReasonCode>('none');
  const [reasonNote, setReasonNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function report() {
    const check = validateReport({
      reporterId: profile.id, reporterRole: profile.role as SafetyRole, reportedId: user.id, reportedRole: user.role,
      category: category ?? '', details,
    }, Date.now());
    if (!check.ok || !category) { setError(check.ok ? 'রিপোর্টের কারণ বেছে নিন।' : check.error); return; }
    setBusy(true); setError(null);
    try {
      await safetyApi.report(supabase, { userId: user.id, category, details: details.trim() || null, sessionKind: session?.kind, sessionId: session?.id, alsoBlock });
      setMessage(alsoBlock ? 'রিপোর্ট জমা হয়েছে এবং ব্লক করা হয়েছে। অ্যাডমিন দেখবেন।' : 'রিপোর্ট জমা হয়েছে। অ্যাডমিন দেখবেন।');
      setMode('idle');
      if (alsoBlock) onBlocked?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function block() {
    setBusy(true); setError(null);
    try {
      if (!blkAudio && !blkVideo && !(chatOn && blkChat)) { setError('অন্তত একটি ব্লক বেছে নিন।'); setBusy(false); return; }
      await safetyApi.blockWithReason(supabase, user.id, { audio: blkAudio, video: blkVideo, chat: chatOn && blkChat, code: reasonCode, note: reasonNote });
      const parts = [blkAudio && 'অডিও সেশন', blkVideo && 'ভিডিও সেশন', chatOn && blkChat && 'চ্যাট'].filter(Boolean).join(', ');
      setMessage(`${user.nickname}-এর জন্য ব্লক করা হয়েছে: ${parts}। বাকিগুলো আগের মতো চলবে।`);
      setMode('idle');
      onBlocked?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      {message && <Banner tone="success" text={message} />}
      {mode === 'idle' && (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Button style={{ flex: 1 }} variant="outline" label="রিপোর্ট করুন" onPress={() => { setMode('report'); setMessage(null); }} />
          <Button style={{ flex: 1 }} variant="danger" label="ব্লক করুন" onPress={() => { setMode('block'); setMessage(null); }} />
        </View>
      )}
      {mode === 'report' && (
        <View style={{ gap: 10 }}>
          <H2>{user.nickname}-কে রিপোর্ট</H2>
          <ChipRow gap={8}>
            {REPORT_CATEGORIES.map((c) => (
              <Chip key={c} label={REPORT_CATEGORY_LABELS[c].bn} active={category === c} onPress={() => setCategory(c)} />
            ))}
          </ChipRow>
          <Field
            label={category === 'other' ? 'বিস্তারিত (দরকার)' : 'বিস্তারিত (ঐচ্ছিক)'}
            value={details}
            onChangeText={setDetails}
            maxLength={SAFETY_RULES.maxReportDetailsLength}
            multiline
          />
          <Chip label="সাথে ব্লকও করুন" active={alsoBlock} onPress={() => setAlsoBlock((v) => !v)} />
          <P soft small>রিপোর্ট গোপন থাকে, যাকে রিপোর্ট করছেন তিনি জানবেন না। জরুরি বিপদে ৯৯৯-এ কল করুন।</P>
          {error && <Banner text={error} />}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button style={{ flex: 1 }} variant="ghost" label="বাতিল" onPress={() => { setMode('idle'); setError(null); }} />
            <Button style={{ flex: 1 }} label="রিপোর্ট পাঠান" busy={busy} disabled={!category} onPress={() => void report()} />
          </View>
        </View>
      )}
      {mode === 'block' && (
        <View style={{ gap: 10 }}>
          <H2>{user.nickname}-কে ব্লক করবেন?</H2>
          <P soft>কোনটা ব্লক করবেন বেছে নিন। প্রতিটি আলাদা: একটি ব্লক করলে বাকিগুলো বন্ধ হবে না। পরে ব্লক তালিকা থেকে পরিবর্তন করা যাবে।</P>
          <ChipRow gap={8}>
            <Chip label={blkAudio ? '✓ অডিও সেশন' : 'অডিও সেশন'} active={blkAudio} onPress={() => setBlkAudio((v) => !v)} />
            <Chip label={blkVideo ? '✓ ভিডিও সেশন' : 'ভিডিও সেশন'} active={blkVideo} onPress={() => setBlkVideo((v) => !v)} />
            {chatOn ? <Chip label={blkChat ? '✓ চ্যাট' : 'চ্যাট'} active={blkChat} onPress={() => setBlkChat((v) => !v)} /> : null}
          </ChipRow>
          <BlockReasonPicker code={reasonCode} onCode={setReasonCode} note={reasonNote} onNote={setReasonNote} />
          {error && <Banner text={error} />}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button style={{ flex: 1 }} variant="ghost" label="বাতিল" onPress={() => { setMode('idle'); setError(null); }} />
            <Button style={{ flex: 1 }} variant="danger" label="ব্লক করুন" busy={busy} onPress={() => void block()} />
          </View>
        </View>
      )}
    </Card>
  );
}

type BlockState = { user_id: string; nickname: string; blocked_at: string; audio: boolean; video: boolean; chat: boolean };

/** One list, three separate switches per person: audio call, video call, chat. */
export function BlockedList() {
  const { supabase } = useSignedIn();
  const chatOn = useChatOn();
  const [rows, setRows] = useState<BlockState[] | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const calls = await safetyApi.myCallBlocks(supabase).catch(async () => (await safetyApi.myBlocks(supabase)).map((b) => ({ ...b, audio: true, video: true })));
      const chats = chatOn ? await chatApi.myBlocks(supabase).catch(() => []) : [];
      const map = new Map<string, BlockState>();
      for (const c of calls) map.set(c.user_id, { user_id: c.user_id, nickname: c.nickname, blocked_at: c.blocked_at, audio: c.audio, video: c.video, chat: false });
      for (const c of chats) {
        const cur = map.get(c.user_id);
        if (cur) cur.chat = true; else map.set(c.user_id, { user_id: c.user_id, nickname: c.nickname, blocked_at: c.blocked_at, audio: false, video: false, chat: true });
      }
      setRows([...map.values()].sort((a, b) => b.blocked_at.localeCompare(a.blocked_at)));
    } catch (e) { setError((e as Error).message); setRows([]); }
  }, [supabase, chatOn]);
  useEffect(() => { void load(); }, [load]);

  async function change(r: BlockState, next: { audio: boolean; video: boolean; chat: boolean }) {
    setBusyId(r.user_id); setError(null);
    try {
      if (next.audio !== r.audio || next.video !== r.video) await safetyApi.setCallBlock(supabase, r.user_id, next.audio, next.video);
      if (chatOn && next.chat !== r.chat) await chatApi.setMessageBlock(supabase, r.user_id, next.chat);
      await load();
    } catch (e) { setError((e as Error).message); } finally { setBusyId(null); }
  }

  return (
    <Card>
      <H2>ব্লক করা তালিকা</H2>
      <P soft small>প্রতিটি আলাদা সুইচ। চাপ দিয়ে ব্লক চালু বা বন্ধ করুন।</P>
      {error && <Banner text={error} />}
      {rows === null ? <P soft>লোড হচ্ছে…</P> : rows.length === 0 ? <P soft>কাউকে ব্লক করা নেই।</P> : rows.map((r) => (
        <View key={r.user_id} style={{ gap: 6, opacity: busyId === r.user_id ? 0.6 : 1 }}>
          <P bold>{r.nickname}</P>
          <P soft small>{formatDate(r.blocked_at)} থেকে</P>
          <ChipRow gap={8}>
            <Chip label={r.audio ? '✓ অডিও সেশন ব্লক' : 'অডিও সেশন'} active={r.audio} onPress={() => void change(r, { audio: !r.audio, video: r.video, chat: r.chat })} />
            <Chip label={r.video ? '✓ ভিডিও সেশন ব্লক' : 'ভিডিও সেশন'} active={r.video} onPress={() => void change(r, { audio: r.audio, video: !r.video, chat: r.chat })} />
            {chatOn ? <Chip label={r.chat ? '✓ চ্যাট ব্লক' : 'চ্যাট'} active={r.chat} onPress={() => void change(r, { audio: r.audio, video: r.video, chat: !r.chat })} /> : null}
          </ChipRow>
        </View>
      ))}
    </Card>
  );
}

/**
 * After-call card, both sides. One button; tapping it opens four options (stacked, narrow-column safe):
 * ভালো লেগেছে / ভালো লাগেনি / পরে জানাবো / block calls. Guest "ভালো লেগেছে" = 5 stars; every other
 * like / dislike is a private note only the admin sees (never shown to the other person, never in a rating).
 */
export function AfterCallCard({ peerId, sessionId, paidSeconds, role, onClose }: { peerId: string; sessionId: string | null; paidSeconds?: number | null; role: 'guest' | 'listener'; onClose?: () => void }) {
  const { supabase } = useSignedIn();
  // On the calling screen (onClose given) the options show directly; a choice closes it after a short thank-you.
  const [open, setOpen] = useState(Boolean(onClose));
  const [hidden, setHidden] = useState(false);
  const [busy, setBusy] = useState(false);
  const [thanks, setThanks] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const guest = role === 'guest';
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    if (!onClose || (!thanks && !blocked)) return;
    const t = setTimeout(onClose, 1800);
    return () => clearTimeout(t);
  }, [thanks, blocked, onClose]);
  async function answer(kind: 'liked' | 'disliked') {
    if (!sessionId) return;
    setBusy(true); setError(null);
    try {
      // Stars need a paid call. A free call's "liked" is saved as the private note instead (no star claim).
      const stars = guest && kind === 'liked' && (paidSeconds ?? 0) > 0;
      if (stars) await safetyApi.rateSession(supabase, 'instant', sessionId, 5, null);
      else await safetyApi.callFeedback(supabase, sessionId, kind);
      setThanks(stars ? 'ধন্যবাদ! ৫ স্টার জমা হয়েছে।' : 'ধন্যবাদ! জানিয়ে দেওয়া হয়েছে।');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (hidden) return null;
  if (!open) {
    return (
      <View style={{ backgroundColor: colors.deep, borderRadius: 14, padding: 10 }}>
        <Button variant="outline" label={guest ? 'এই শ্রোতার সাথে কেমন লাগলো?' : 'এই অতিথির সাথে কেমন লাগলো?'} onPress={() => setOpen(true)} />
      </View>
    );
  }
  return (
    <View style={{ gap: 6, backgroundColor: colors.deep, borderRadius: 14, padding: 10 }}>
      {thanks ? <P light small bold>{thanks}</P> : (
        <>
          {sessionId ? <Button label="আমার খুব ভালো লেগেছে" busy={busy} onPress={() => void answer('liked')} /> : null}
          {sessionId ? <Button variant="outline" label="ভালো লাগেনি" busy={busy} onPress={() => void answer('disliked')} /> : null}
          <Button variant="outline" label="পরে জানাবো" onPress={() => (onClose ? onClose() : setHidden(true))} />
        </>
      )}
      {error ? <Banner text={error} /> : null}
      <QuickCallBlock userId={peerId} onDone={() => setBlocked(true)} label={guest ? 'উনার কাছে আর সেশনের অনুরোধ না যাক' : 'উনার আর সেশনের অনুরোধ না আসুক'} light
        intro={guest ? 'এই শ্রোতার কাছে আর সেশনের অনুরোধ যাবে না' : 'এই গেস্টের কাছ থেকে আর সেশনের অনুরোধ আসবে না'}
        doneText={guest ? 'ব্লক করা হয়েছে। এই শ্রোতার কাছে আর সেশনের অনুরোধ যাবে না।' : 'ব্লক করা হয়েছে। উনার আর সেশনের অনুরোধ আপনার কাছে আসবে না।'} />
    </View>
  );
}

/** Optional reason for a block. Nothing chosen = block without a reason. Stacked buttons (narrow-column safe). */
function BlockReasonPicker({ code, onCode, note, onNote, light = false }: { code: BlockReasonCode; onCode: (c: BlockReasonCode) => void; note: string; onNote: (t: string) => void; light?: boolean }) {
  return (
    <View style={{ gap: 6 }}>
      <P soft={!light} light={light} small>কারণ (ঐচ্ছিক) — না দিলেও ব্লক হবে</P>
      {BLOCK_REASON_CHOICES.map((r) => (
        <Button key={r.code} variant={code === r.code ? 'primary' : 'outline'} label={(code === r.code ? '✓ ' : '') + r.label} onPress={() => onCode(code === r.code ? 'none' : r.code)} />
      ))}
      <Field label="নিজের কথায় লিখুন (শুধু অ্যাডমিন দেখবেন)" value={note} onChangeText={onNote} maxLength={300} multiline />
      <P soft={!light} light={light} small>নির্বাচিত কারণ ওনাকে জানানো হবে। হাতে লেখা কথা ওনাকে জানানো হবে না।</P>
    </View>
  );
}

/** "No more session requests" block (audio + video; chat is not touched). First tap opens the optional reason, then confirm. */
export function QuickCallBlock({ userId, label = 'আর সেশন না যাক', intro = 'এই শ্রোতার কাছে আর সেশনের অনুরোধ যাবে না', doneText = 'ব্লক করা হয়েছে। এই শ্রোতার কাছে আর সেশনের অনুরোধ যাবে না।', onDone, light = false }: { userId: string; label?: string; intro?: string; doneText?: string; onDone?: () => void; light?: boolean }) {
  const { supabase } = useSignedIn();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState<BlockReasonCode>('none');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  async function go() {
    setBusy(true); setError(null);
    try {
      await safetyApi.blockWithReason(supabase, userId, { audio: true, video: true, chat: false, code, note });
      setDone(true);
      onDone?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (done) return <P soft small>{`${doneText} পরে "রেটিং ও ব্লক তালিকা" থেকে খুলতে পারবেন।`}</P>;
  if (!open) return <Button variant="danger" label={label} onPress={() => setOpen(true)} />;
  return (
    <View style={{ gap: 8 }}>
      <P light={light} bold>{intro}</P>
      <BlockReasonPicker code={code} onCode={setCode} note={note} onNote={setNote} light={light} />
      {error ? <Banner text={error} /> : null}
      <Button variant="danger" label="ব্লক করুন" busy={busy} onPress={() => void go()} />
      <Button variant="ghost" label="বাতিল" onPress={() => { setOpen(false); setError(null); }} />
    </View>
  );
}
