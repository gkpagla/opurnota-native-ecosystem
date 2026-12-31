import { useEffect, useRef, useState } from 'react';
import { Linking, Modal, Pressable, Text, TextInput, View } from 'react-native';
import { RtcSurfaceView, VideoSourceType } from 'react-native-agora';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatDateTime } from '@opurnota/native-ui/src/admin-kit';
import { supabase } from './supabase';
import { colors } from './theme';
import { Btn, Card, Note, taka } from './ui';
import { useScreenShare } from './useScreenShare';

/** Bottom sheet: title + summary (name and action/amount) + one fixed reason + confirm. */
export function ConfirmSheet({ title, summary, reasons, confirmLabel, danger, busy, error, onConfirm, onClose }: {
  title: string; summary: string; reasons: string[]; confirmLabel: string; danger?: boolean; busy: boolean; error: string;
  onConfirm: (reason: string) => void; onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [reason, setReason] = useState(reasons[0] ?? '');
  return (
    <Modal transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: '#0008' }} onPress={onClose} accessibilityLabel="বন্ধ করুন" />
      <View style={{ backgroundColor: colors.white, padding: 16, paddingBottom: 16 + insets.bottom, gap: 10, borderTopLeftRadius: 24, borderTopRightRadius: 24 }}>
        <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text }}>{title}</Text>
        <Text style={{ color: colors.text, fontSize: 15 }}>{summary}</Text>
        {reasons.map((r) => (
          <Pressable key={r} accessibilityRole="radio" onPress={() => setReason(r)}
            style={{ padding: 12, borderRadius: 14, borderWidth: 1.5, borderColor: reason === r ? colors.brand : colors.border, backgroundColor: reason === r ? colors.brandSoft : colors.white }}>
            <Text style={{ color: colors.text }}>{r}</Text>
          </Pressable>
        ))}
        {error ? <Note tone="error" text={error} /> : null}
        <Btn label={confirmLabel} kind={danger ? 'danger' : 'primary'} busy={busy} onPress={() => onConfirm(reason)} />
        <Btn label="ফিরে যান" kind="outline" disabled={busy} onPress={onClose} />
      </View>
    </Modal>
  );
}

type Pending = 'suspend' | 'unsuspend' | 'verify' | 'unverify';
const REASONS: Record<Pending, string[]> = {
  suspend: ['ব্যবহারের নীতি লঙ্ঘন', 'অ্যাকাউন্টের নিরাপত্তা যাচাই'],
  unsuspend: ['পর্যালোচনা সম্পন্ন', 'সাময়িক নিষেধাজ্ঞা শেষ'],
  verify: ['পরিচয় যাচাই করা হয়েছে'],
  unverify: ['যাচাইয়ের তথ্য সংশোধন দরকার', 'পরিচয়ের তথ্য মেলেনি'],
};
const TITLE: Record<Pending, string> = { suspend: 'অ্যাকাউন্ট সাসপেন্ড করবেন?', unsuspend: 'অ্যাকাউন্ট আবার চালু করবেন?', verify: 'যাচাইকৃত চিহ্ন দেবেন?', unverify: 'যাচাই তুলে নেবেন?' };

/** Suspend / reactivate / verify / withdraw verification (users.manage). Same checked RPCs as the website. */
export function AccountActions({ user, onDone }: {
  user: { id: string; nickname: string; status: string; is_verified: boolean }; onDone: (text: string) => void;
}) {
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function confirm(reason: string) {
    if (!pending) return;
    setBusy(true); setError('');
    const r = pending === 'suspend' || pending === 'unsuspend'
      ? await supabase.rpc('admin_set_suspended_checked', { p_user: user.id, p_suspended: pending === 'suspend', p_reason: reason })
      : await supabase.rpc('admin_set_verified_checked', { p_user: user.id, p_verified: pending === 'verify', p_reason: reason });
    setBusy(false);
    if (r.error) { setError(/Permission/.test(r.error.message) ? 'আপনার এই কাজের অনুমতি নেই।' : 'পরিবর্তন হয়নি। আবার চেষ্টা করুন।'); return; }
    setPending(null);
    onDone('পরিবর্তন সংরক্ষিত হয়েছে (অডিট লগে লেখা হয়েছে)।');
  }
  return (
    <View style={{ gap: 8 }}>
      {user.status === 'active' ? <Btn label="সাসপেন্ড করুন" kind="danger" onPress={() => setPending('suspend')} /> : null}
      {user.status === 'suspended' ? <Btn label="আবার চালু করুন" onPress={() => setPending('unsuspend')} /> : null}
      <Btn label={user.is_verified ? 'যাচাই তুলে নিন' : 'যাচাইকৃত করুন'} kind="outline" onPress={() => setPending(user.is_verified ? 'unverify' : 'verify')} />
      {pending ? (
        <ConfirmSheet title={TITLE[pending]} summary={`${user.nickname}${pending === 'suspend' ? ' — সেশন, রিকুয়েস্ট ও অনলাইন বন্ধ হবে।' : ''}`}
          reasons={REASONS[pending]} confirmLabel="নিশ্চিত করুন" danger={pending === 'suspend'} busy={busy} error={error}
          onConfirm={(r) => void confirm(r)} onClose={() => { if (!busy) { setPending(null); setError(''); } }} />
      ) : null}
    </View>
  );
}

/** "250", "250.5", Bangla digits -> paisa. Null when invalid. */
function parseTaka(text: string): number | null {
  const t = text.trim().replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)));
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}

/** Add money to a Guest wallet (wallet.adjust). One request id is kept until success, so a retry never credits twice. */
export function WalletCredit({ user, onDone }: { user: { id: string; nickname: string }; onDone: (text: string) => void }) {
  const [amount, setAmount] = useState('');
  const [paisa, setPaisa] = useState<number | null>(null);
  const requestId = useRef<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [local, setLocal] = useState('');
  async function credit(reason: string) {
    if (paisa === null) return;
    if (!requestId.current) requestId.current = uuid();
    setBusy(true); setError('');
    const { error: e } = await supabase.rpc('admin_wallet_credit', { p_id: requestId.current, p_user: user.id, p_paisa: paisa, p_reason: reason.slice(0, 200) });
    setBusy(false);
    if (e) {
      if (e.code === '42501') { requestId.current = null; setError('অনুমতি নেই, অথবা ২-ধাপ যাচাইসহ লগইন দরকার।'); }
      else setError('টাকা যোগ নিশ্চিত হয়নি। একই তথ্য দিয়ে আবার চেষ্টা করুন।');
      return;
    }
    requestId.current = null; setPaisa(null); setAmount('');
    onDone(`${taka(paisa)} যোগ হয়েছে (অডিট লগে লেখা হয়েছে)।`);
  }
  return (
    <Card>
      <Text style={{ fontWeight: '800', color: colors.text }}>গেস্টের ওয়ালেটে টাকা যোগ</Text>
      <Text style={{ color: colors.muted, fontSize: 12 }}>পেমেন্ট রিকুয়েস্ট থাকলে চ্যাট বা টাকা ট্যাব থেকে অনুমোদন দিন। একই পেমেন্ট আবার এখানে যোগ করবেন না।</Text>
      <TextInput value={amount} onChangeText={setAmount} editable={!requestId.current} keyboardType="decimal-pad" placeholder="পরিমাণ (টাকা)" placeholderTextColor={colors.muted}
        style={{ minHeight: 46, borderRadius: 23, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 16, color: colors.text, backgroundColor: colors.white }} />
      {local ? <Note tone="error" text={local} /> : null}
      <Btn label="টাকা যোগ করুন" kind="outline" onPress={() => {
        const v = parseTaka(amount);
        if (v === null || v <= 0 || v > 100_000_000) { setLocal('পরিমাণ ঠিকভাবে লিখুন।'); return; }
        setLocal(''); setPaisa(v);
      }} />
      {paisa !== null ? (
        <ConfirmSheet title="ওয়ালেটে টাকা যোগ করবেন?" summary={`${user.nickname}-এর ওয়ালেটে ${taka(paisa)} যোগ হবে। কেটে নেওয়ার অপশন নেই।`}
          reasons={['ম্যানুয়াল ব্যালেন্স সংশোধন', 'অনুমোদিত ক্রেডিট যোগ']} confirmLabel={`${taka(paisa)} যোগ করুন`} busy={busy} error={error}
          onConfirm={(r) => void credit(r)} onClose={() => { if (!busy) { setPaisa(null); setError(''); } }} />
      ) : null}
    </Card>
  );
}

/** Deduct money from a Guest/Listener wallet (wallet.adjust). One request id per attempt; server refuses to go below zero. */
export function WalletDebit({ user, onDone }: { user: { id: string; nickname: string }; onDone: (text: string) => void }) {
  const [amount, setAmount] = useState('');
  const [paisa, setPaisa] = useState<number | null>(null);
  const requestId = useRef<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [local, setLocal] = useState('');
  async function debit(reason: string) {
    if (paisa === null) return;
    if (!requestId.current) requestId.current = uuid();
    setBusy(true); setError('');
    const { error: e } = await supabase.rpc('admin_wallet_debit', { p_id: requestId.current, p_user: user.id, p_paisa: paisa, p_reason: reason.slice(0, 200) });
    setBusy(false);
    if (e) {
      if (e.code === '42501') { requestId.current = null; setError('অনুমতি নেই, অথবা ২-ধাপ যাচাইসহ লগইন দরকার।'); }
      else if (/Insufficient/i.test(e.message)) { requestId.current = null; setError('ব্যালেন্সে এত টাকা নেই।'); }
      else setError('টাকা কাটা নিশ্চিত হয়নি। একই তথ্য দিয়ে আবার চেষ্টা করুন।');
      return;
    }
    requestId.current = null; setPaisa(null); setAmount('');
    onDone(`${taka(paisa)} কাটা হয়েছে (অডিট লগে লেখা হয়েছে)।`);
  }
  return (
    <Card>
      <Text style={{ fontWeight: '800', color: colors.text }}>ওয়ালেট থেকে টাকা কাটুন</Text>
      <TextInput value={amount} onChangeText={setAmount} editable={!requestId.current} keyboardType="decimal-pad" placeholder="পরিমাণ (টাকা)" placeholderTextColor={colors.muted}
        style={{ minHeight: 46, borderRadius: 23, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 16, color: colors.text, backgroundColor: colors.white }} />
      {local ? <Note tone="error" text={local} /> : null}
      <Btn label="টাকা কাটুন" kind="outline" onPress={() => {
        const v = parseTaka(amount);
        if (v === null || v <= 0 || v > 100_000_000) { setLocal('পরিমাণ ঠিকভাবে লিখুন।'); return; }
        setLocal(''); setPaisa(v);
      }} />
      {paisa !== null ? (
        <ConfirmSheet title="ওয়ালেট থেকে টাকা কাটবেন?" summary={`${user.nickname}-এর ওয়ালেট থেকে ${taka(paisa)} কাটা হবে। এটি ফেরানো যাবে না।`}
          reasons={['ভুলে বেশি জমা সংশোধন', 'ম্যানুয়াল ব্যালেন্স সংশোধন']} confirmLabel={`${taka(paisa)} কাটুন`} danger busy={busy} error={error}
          onConfirm={(r) => void debit(r)} onClose={() => { if (!busy) { setPaisa(null); setError(''); } }} />
      ) : null}
    </Card>
  );
}

/** Separate two users (users.manage): no calls, bookings or chat between them; both get a notice. Lift is audited. */
export function SeparateUsers({ user, onDone }: { user: { id: string; nickname: string }; onDone: (text: string) => void }) {
  const [list, setList] = useState<{ id: string; other_name: string; other_phone: string; reason: string }[]>([]);
  const [phone, setPhone] = useState('');
  const [pending, setPending] = useState<{ kind: 'sep' } | { kind: 'lift'; id: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = () => void supabase.rpc('admin_separations_checked', { p_user: user.id }).then(({ data }) => setList((data as typeof list) ?? []));
  useEffect(load, [user.id]);
  async function confirm(reason: string) {
    if (!pending) return;
    setBusy(true); setError('');
    const r = pending.kind === 'sep'
      ? await supabase.rpc('admin_separate_users_checked', { p_user: user.id, p_other_phone: phone, p_reason: reason })
      : await supabase.rpc('admin_lift_separation_checked', { p_id: pending.id, p_reason: reason });
    setBusy(false);
    if (r.error) { setError(/user_not_found/.test(r.error.message) ? 'এই নম্বরের ইউজার পাওয়া যায়নি।' : /already_separated/.test(r.error.message) ? 'এরা আগে থেকেই আলাদা।' : 'হয়নি। আবার চেষ্টা করুন।'); return; }
    setPending(null); setPhone(''); load();
    onDone(pending.kind === 'sep' ? 'দুজনকে আলাদা করা হয়েছে, দুজনকেই নোটিশ গেছে।' : 'আলাদা করা তুলে নেওয়া হয়েছে।');
  }
  return (
    <Card>
      <Text style={{ fontWeight: '800', color: colors.text }}>দুজনকে আলাদা করুন</Text>
      <Text style={{ color: colors.muted, fontSize: 12 }}>এই ইউজার ও অন্য ইউজারের মধ্যে সেশন, বুকিং ও মেসেজ বন্ধ হবে। চলমান সেশন কাটবে না; আগামী বুকিং বাতিল হয়ে পুরো টাকা ফেরত যাবে।</Text>
      {list.map((s) => (
        <View key={s.id} style={{ gap: 4, paddingVertical: 4 }}>
          <Text style={{ color: colors.text, fontWeight: '600' }}>{s.other_name} · {s.other_phone}</Text>
          <Btn label="আলাদা করা তুলে নিন" kind="outline" onPress={() => setPending({ kind: 'lift', id: s.id })} />
        </View>
      ))}
      <TextInput value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="অন্য ইউজারের ফোন নম্বর" placeholderTextColor={colors.muted}
        style={{ minHeight: 46, borderRadius: 23, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 16, color: colors.text, backgroundColor: colors.white }} />
      <Btn label="আলাদা করুন" kind="danger" disabled={phone.replace(/\D/g, '').length < 6} onPress={() => setPending({ kind: 'sep' })} />
      {pending ? (
        <ConfirmSheet title={pending.kind === 'sep' ? 'দুজনকে আলাদা করবেন?' : 'আলাদা করা তুলে নেবেন?'}
          summary={pending.kind === 'sep' ? `${user.nickname} ও ${phone} — দুজনেই নোটিশ পাবেন।` : user.nickname}
          reasons={pending.kind === 'sep' ? ['হয়রানি/অভিযোগ', 'নিরাপত্তার কারণে'] : ['পর্যালোচনা সম্পন্ন', 'ভুল করে আলাদা করা হয়েছিল']}
          confirmLabel="নিশ্চিত করুন" danger={pending.kind === 'sep'} busy={busy} error={error}
          onConfirm={(r) => void confirm(r)} onClose={() => { if (!busy) { setPending(null); setError(''); } }} />
      ) : null}
    </Card>
  );
}

function uuid() {
  const c = globalThis.crypto as { randomUUID?: () => string } | undefined;
  if (c?.randomUUID) return c.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => { const r = (Math.random() * 16) | 0; return (ch === 'x' ? r : (r & 3) | 8).toString(16); });
}

export function ListenerLocation({ userId }: { userId: string }) {
  const [loc, setLoc] = useState<{ latitude: number; longitude: number; shared_at: string } | null | undefined>(undefined);
  useEffect(() => {
    void supabase.from('listener_work_location').select('latitude,longitude,shared_at').eq('user_id', userId).maybeSingle()
      .then(({ data }) => setLoc((data as { latitude: number; longitude: number; shared_at: string } | null) ?? null));
  }, [userId]);
  if (!loc) return loc === null ? <Card><Text style={{ fontWeight: '800', color: colors.text }}>কাজের লোকেশন</Text><Text style={{ color: colors.muted }}>লোকেশন শেয়ার করা হয়নি।</Text></Card> : null;
  return (
    <Card>
      <Text style={{ fontWeight: '800', color: colors.text }}>কাজের লোকেশন</Text>
      <Text style={{ color: colors.text }}>{loc.latitude.toFixed(5)}, {loc.longitude.toFixed(5)}</Text>
      <Text style={{ color: colors.muted, fontSize: 12 }}>শেয়ার: {formatDateTime(loc.shared_at)}</Text>
      <Btn label="ম্যাপে দেখুন" kind="outline" onPress={() => void Linking.openURL(`https://www.google.com/maps?q=${loc.latitude},${loc.longitude}`)} />
    </Card>
  );
}

function whatsappNumber(phone: string | null | undefined): string | null {
  if (!phone || !/^[+\d\s().-]+$/.test(phone)) return null;
  let d = phone.replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (/^01\d{9}$/.test(d)) d = '88' + d; else if (/^1[3-9]\d{8}$/.test(d)) d = '880' + d;
  return /^[1-9]\d{7,14}$/.test(d) ? d : null;
}

export function WhatsAppButtons({ phone }: { phone: string | null }) {
  const n = whatsappNumber(phone);
  if (!n) return null;
  const open = (pkg: string) => void Linking.openURL(`intent://wa.me/${n}#Intent;scheme=https;package=${pkg};end`).catch(() => Linking.openURL(`https://wa.me/${n}`));
  return (
    <View style={{ flexDirection: 'row', gap: 8 }}>
      <Btn label="WhatsApp" kind="outline" style={{ flex: 1 }} onPress={() => open('com.whatsapp')} />
      <Btn label="WhatsApp Business" kind="outline" style={{ flex: 1, paddingHorizontal: 6 }} onPress={() => open('com.whatsapp.w4b')} />
    </View>
  );
}

/** Screen share viewing (user must accept; nothing is recorded). */
export function ScreenShareCard({ userId }: { userId: string }) {
  const s = useScreenShare(userId);
  return (
    <Card>
      <Text style={{ fontWeight: '800', color: colors.text }}>স্ক্রিন শেয়ার (ভয়েসসহ)</Text>
      <Text style={{ color: colors.muted, fontSize: 12 }}>ব্যবহারকারীকে অ্যাপে রাজি হতে হবে। তিনি যেকোনো সময় বন্ধ করতে পারবেন। কিছু রেকর্ড হয় না।</Text>
      {s.note ? <Note text={s.note} /> : null}
      {s.phase === 'idle' || s.phase === 'done' ? <Btn label="স্ক্রিন শেয়ারের রিকুয়েস্ট পাঠান" kind="outline" onPress={() => void s.start()} /> : null}
      {s.phase === 'waiting' ? <><Text style={{ color: colors.text }}>ব্যবহারকারীর উত্তরের অপেক্ষা…</Text><Btn label="বাতিল" kind="outline" onPress={() => void s.end()} /></> : null}
      {s.phase === 'live' ? (
        <>
          <View style={{ height: 420, backgroundColor: '#000', borderRadius: 14, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
            {s.remoteUid !== null
              ? <RtcSurfaceView style={{ width: '100%', height: '100%' }} canvas={{ uid: s.remoteUid, sourceType: VideoSourceType.VideoSourceRemote }} />
              : <Text style={{ color: '#fff' }}>স্ক্রিন আসার অপেক্ষা…</Text>}
          </View>
          <Btn label="স্ক্রিন শেয়ার শেষ করুন" kind="danger" onPress={() => void s.end()} />
        </>
      ) : null}
    </Card>
  );
}

/** Video session chat history of one user (kept only in our database; users cannot see it after the call). */
export function CallChatHistory({ userId }: { userId: string }) {
  const [rows, setRows] = useState<{ id: string; call_key: string; body: string; created_at: string; sender_name: string; recipient_name: string }[] | null>(null);
  const [busy, setBusy] = useState(false);
  async function load() {
    setBusy(true);
    const { data } = await supabase.rpc('admin_call_chat_history', { p_user: userId, p_before: null });
    setRows((data as typeof rows) ?? []); setBusy(false);
  }
  return (
    <Card>
      <Text style={{ fontWeight: '800', color: colors.text }}>ভিডিও সেশনের চ্যাট ইতিহাস</Text>
      {rows === null ? <Btn label="দেখুন" kind="outline" busy={busy} onPress={() => void load()} /> : null}
      {rows?.length === 0 ? <Text style={{ color: colors.muted }}>কোনো চ্যাট নেই।</Text> : null}
      {rows?.map((m) => (
        <View key={m.id} style={{ paddingVertical: 4 }}>
          <Text style={{ color: colors.muted, fontSize: 11 }}>{m.sender_name} → {m.recipient_name} · {formatDateTime(m.created_at)}</Text>
          <Text style={{ color: colors.text }}>{m.body}</Text>
        </View>
      ))}
    </Card>
  );
}
