import { useCallback, useEffect, useState } from 'react';
import { FlatList, Modal, Pressable, RefreshControl, Text, TextInput, View } from 'react-native';
import { formatDateTime } from '@opurnota/native-ui/src/admin-kit';
import { useAdmin } from './session';
import { supabase } from './supabase';
import { colors } from './theme';
import { Btn, Card, Note, taka } from './ui';

type Kind = 'deposit' | 'withdrawal';
type Row = {
  id: string; user_id: string; nickname: string | null; paisa: number; status: 'pending' | 'approved' | 'paid' | 'rejected';
  method: 'bkash' | 'nagad' | 'rocket' | null; account: string | null; ref: string | null; due_on: string | null; created_at: string;
};
const METHODS = { bkash: 'bKash', nagad: 'Nagad', rocket: 'Rocket' } as const;
const TRX = /^[A-Za-z0-9]{4,40}$/;
const REJECT_REASONS = ['পেমেন্ট পাওয়া যায়নি', 'লেনদেনের তথ্য মেলেনি', 'ব্যবহারকারীর অনুরোধে'];

const isDue = (due: string | null) => !due || due <= new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Dhaka' }).format(new Date());

type Action = { row: Row; action: 'approved' | 'paid' | 'rejected'; method: string | null; reference: string | null };

/** Deposit and withdraw requests. Same server functions and rules as the admin website; wallet adjustment is NOT here. */
export function Money() {
  const { can } = useAdmin();
  const manage = can('payouts.manage');
  const [kind, setKind] = useState<Kind>('deposit');
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');
  const [busy, setBusy] = useState(true);
  const [pick, setPick] = useState<Row | null>(null);
  const [confirm, setConfirm] = useState<Action | null>(null);

  const load = useCallback(async () => {
    setBusy(true);
    const { data, error: e } = await supabase.rpc('admin_cash_requests_checked', { p_kind: kind, p_offset: 0 });
    setBusy(false);
    if (e) { setError('তালিকা লোড হয়নি।'); return; }
    setError('');
    setRows(((data ?? []) as Row[]).filter((r) => r.status === 'pending'));
  }, [kind]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const channel = supabase.channel('admin-cash')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'cash_requests' }, () => { void load(); })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [load]);

  return (
    <View style={{ flex: 1, padding: 12, gap: 8 }}>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {(['deposit', 'withdrawal'] as const).map((k) => (
          <Btn key={k} label={k === 'deposit' ? 'ডিপোজিট' : 'উইথড্র'} kind={kind === k ? 'primary' : 'outline'} style={{ flex: 1 }}
            onPress={() => { setKind(k); setOk(''); }} />
        ))}
      </View>
      {ok ? <Note text={ok} /> : null}
      {error ? <Note tone="error" text={error} /> : null}
      {!manage ? <Note text="আপনার শুধু দেখার অনুমতি আছে।" /> : null}
      <FlatList data={rows} keyExtractor={(r) => r.id} contentContainerStyle={{ gap: 8 }}
        refreshControl={<RefreshControl refreshing={busy} onRefresh={() => void load()} />}
        ListEmptyComponent={busy ? undefined : <Text style={{ color: colors.muted, textAlign: 'center', marginTop: 24 }}>কোনো অপেক্ষমাণ রিকুয়েস্ট নেই।</Text>}
        renderItem={({ item }) => (
          <Card onPress={manage ? () => setPick(item) : undefined}>
            <Text style={{ fontWeight: '800', fontSize: 16, color: colors.text }}>{item.nickname ?? item.user_id.slice(0, 8)}</Text>
            <Text style={{ fontSize: 22, fontWeight: '800', color: colors.brandDark }}>{taka(item.paisa)}</Text>
            <Text style={{ color: colors.muted, fontSize: 12 }}>{formatDateTime(item.created_at)}</Text>
            {item.account ? <Text style={{ color: colors.text }}>{item.method ? METHODS[item.method] : ''} · {item.account}</Text> : null}
            {item.due_on ? <Text style={{ color: colors.muted, fontSize: 12 }}>পেমেন্টের তারিখ: {item.due_on}{isDue(item.due_on) ? '' : ' (এখনও হয়নি)'}</Text> : null}
          </Card>
        )} />
      {pick ? <Decide row={pick} kind={kind} onClose={() => setPick(null)} onNext={(a) => { setPick(null); setConfirm(a); }} /> : null}
      {confirm ? <Confirm a={confirm} kind={kind} onClose={() => setConfirm(null)} onDone={(text) => { setConfirm(null); setOk(text); void load(); }} /> : null}
    </View>
  );
}

function Decide({ row, kind, onClose, onNext }: { row: Row; kind: Kind; onClose: () => void; onNext: (a: Action) => void }) {
  const [method, setMethod] = useState<'bkash' | 'nagad' | 'rocket'>('bkash');
  const [ref, setRef] = useState('');
  const [checked, setChecked] = useState(false);
  const [reject, setReject] = useState(false);
  const withdrawal = kind === 'withdrawal';
  const due = !withdrawal || isDue(row.due_on);
  const valid = TRX.test(ref.trim()) && checked && due;
  return (
    <Modal transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: '#0008' }}>
        <View style={{ backgroundColor: colors.card, padding: 16, borderTopLeftRadius: 20, borderTopRightRadius: 20, gap: 10 }}>
          <Text style={{ fontWeight: '800', fontSize: 18 }}>{row.nickname ?? ''} · {taka(row.paisa)}</Text>
          {reject ? (
            <>
              <Text style={{ color: colors.muted }}>বাতিলের কারণ বেছে নিন{withdrawal ? ' (টাকা ওয়ালেটে ফেরত যাবে)' : ''}:</Text>
              {REJECT_REASONS.map((r) => <Btn key={r} label={r} kind="outline" onPress={() => onNext({ row, action: 'rejected', method: null, reference: null })} />)}
            </>
          ) : (
            <>
              {!withdrawal ? (
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  {(Object.keys(METHODS) as (keyof typeof METHODS)[]).map((m) => (
                    <Btn key={m} label={METHODS[m]} kind={method === m ? 'primary' : 'outline'} style={{ flex: 1 }} onPress={() => setMethod(m)} />
                  ))}
                </View>
              ) : row.account ? <Text>{row.method ? METHODS[row.method] : ''} · {row.account}</Text> : null}
              <TextInput accessibilityLabel="TrxID" value={ref} onChangeText={setRef} autoCapitalize="characters" maxLength={40} placeholder="Transaction ID (ইংরেজি অক্ষর/সংখ্যা)"
                style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 14, paddingHorizontal: 12, minHeight: 46 }} />
              <Pressable onPress={() => setChecked(!checked)} style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                <Text style={{ fontSize: 22 }}>{checked ? '☑' : '☐'}</Text>
                <Text style={{ flex: 1 }}>{withdrawal ? 'ঠিক পরিমাণ টাকা ওই অ্যাকাউন্টে পাঠিয়েছি' : 'ঠিক পরিমাণ টাকা পেমেন্ট অ্যাপে পেয়েছি'}</Text>
              </Pressable>
              {!due ? <Note tone="error" text="এই উইথড্রর পেমেন্টের তারিখ এখনও হয়নি।" /> : null}
              <Btn label={withdrawal ? 'পাঠানো হয়েছে — পরের ধাপ' : 'অনুমোদন — পরের ধাপ'} disabled={!valid}
                onPress={() => onNext({ row, action: withdrawal ? 'paid' : 'approved', method: withdrawal ? null : method, reference: ref.trim() })} />
              <Btn label="বাতিল করুন" kind="danger" onPress={() => setReject(true)} />
            </>
          )}
          <Btn label="ফিরে যান" kind="outline" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

/** Last check before money moves: name and amount shown again, one button to confirm. */
function Confirm({ a, kind, onClose, onDone }: { a: Action; kind: Kind; onClose: () => void; onDone: (text: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const reject = a.action === 'rejected';
  async function go() {
    setBusy(true); setError('');
    const reason = reject ? REJECT_REASONS[0]! : kind === 'deposit' ? 'পেমেন্ট যাচাই করা হয়েছে' : 'উত্তোলনের টাকা পাঠানো হয়েছে';
    const { error: e } = await supabase.rpc('admin_review_cash_checked', {
      p_id: a.row.id, p_action: a.action, p_method: a.method, p_ref: a.reference, p_reason: reason,
    });
    setBusy(false);
    if (e) { setError(/already processed/i.test(e.message) ? 'এটি আগেই প্রক্রিয়া হয়েছে।' : 'নিশ্চিত হয়নি। পরিমাণ, তারিখ ও TrxID দেখুন।'); return; }
    onDone(reject ? 'রিকুয়েস্ট বাতিল হয়েছে।' : kind === 'deposit' ? 'ওয়ালেটে টাকা যোগ হয়েছে।' : 'পেমেন্ট রেকর্ড হয়েছে।');
  }
  return (
    <Modal transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'center', padding: 20, backgroundColor: '#0008' }}>
        <View style={{ backgroundColor: colors.card, padding: 18, borderRadius: 20, gap: 10 }}>
          <Text style={{ fontWeight: '800', fontSize: 18 }}>{reject ? 'বাতিল করবেন?' : kind === 'deposit' ? 'ডিপোজিট অনুমোদন করবেন?' : 'পেমেন্ট হয়েছে বলে রেকর্ড করবেন?'}</Text>
          <Text style={{ fontSize: 16 }}>{a.row.nickname}</Text>
          <Text style={{ fontSize: 26, fontWeight: '800', color: colors.brandDark }}>{taka(a.row.paisa)}</Text>
          {a.reference ? <Text>TrxID {a.reference.toUpperCase()}</Text> : null}
          {!reject && kind === 'deposit' ? <Text style={{ color: colors.muted }}>ব্যবহারকারীর ওয়ালেটে {taka(a.row.paisa)} যোগ হবে।</Text> : null}
          {error ? <Note tone="error" text={error} /> : null}
          <Btn label="নিশ্চিত" kind={reject ? 'danger' : 'primary'} busy={busy} onPress={() => void go()} />
          <Btn label="ফিরে যান" kind="outline" disabled={busy} onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}
