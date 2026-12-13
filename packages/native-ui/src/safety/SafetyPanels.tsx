import { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import {
  REPORT_CATEGORIES, REPORT_CATEGORY_LABELS, SAFETY_RULES, validateRating, validateReport,
  type ReportCategory, type SafetyRole, type SessionKind,
} from '@opurnota/shared-core';
import { useSignedIn } from '../auth';
import { formatDate, formatDateTime } from '../format';
import { colors } from '../theme';
import { Banner, Button, Card, Chip, Field, H2, P } from '../ui';
import { safetyApi, type BlockedRow, type RateableSessionRow } from './api';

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
      await safetyApi.blockUser(supabase, user.id);
      setMessage(`${user.nickname}-কে ব্লক করা হয়েছে। আপনারা আর একে অপরকে দেখবেন না, কল বা বুকিং করতে পারবেন না।`);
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
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {REPORT_CATEGORIES.map((c) => (
              <Chip key={c} label={REPORT_CATEGORY_LABELS[c].bn} active={category === c} onPress={() => setCategory(c)} />
            ))}
          </View>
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
          <P soft>ব্লক করলে আপনারা একে অপরকে দেখবেন না, কল বা বুকিং করতে পারবেন না। প্রোফাইল থেকে পরে আনব্লক করা যাবে।</P>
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

export function BlockedList() {
  const { supabase } = useSignedIn();
  const [rows, setRows] = useState<BlockedRow[] | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try { setRows(await safetyApi.myBlocks(supabase)); } catch (e) { setError((e as Error).message); setRows([]); }
  }, [supabase]);
  useEffect(() => { void load(); }, [load]);

  async function unblock(id: string) {
    setBusyId(id); setError(null);
    try { await safetyApi.unblockUser(supabase, id); await load(); } catch (e) { setError((e as Error).message); } finally { setBusyId(null); }
  }

  return (
    <Card>
      <H2>ব্লক করা তালিকা</H2>
      {error && <Banner text={error} />}
      {rows === null ? <P soft>লোড হচ্ছে…</P> : rows.length === 0 ? <P soft>কাউকে ব্লক করা নেই।</P> : rows.map((r) => (
        <View key={r.user_id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <View style={{ flex: 1 }}>
            <P bold>{r.nickname}</P>
            <P soft small>{formatDate(r.blocked_at)} থেকে</P>
          </View>
          <Button variant="outline" label="আনব্লক" busy={busyId === r.user_id} onPress={() => void unblock(r.user_id)} />
        </View>
      ))}
    </Card>
  );
}
