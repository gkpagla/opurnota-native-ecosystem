import { useCallback, useEffect, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FlatList, KeyboardAvoidingView, Modal, Pressable, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import { formatDateTime } from '@opurnota/native-ui/src/admin-kit';
import { useAdmin } from './session';
import { supabase } from './supabase';
import { colors } from './theme';
import { CheckIcon, TakaIcon } from './icons';
import { Avatar, Btn, Card, Note, taka } from './ui';

type Kind = 'deposit' | 'withdrawal' | 'app';
type Row = {
  id: string; user_id: string; nickname: string | null; paisa: number; status: 'pending' | 'approved' | 'paid' | 'rejected';
  method: 'bkash' | 'nagad' | 'rocket' | null; account: string | null; ref: string | null; due_on: string | null; created_at: string;
};
type AppRow = {
  id: string; nickname: string | null; legal_name: string | null; kyc_verified: boolean; blocked: boolean; method: 'bkash' | 'nagad' | 'bank';
  account_name: string; account_number: string; bank_name: string | null; branch: string | null; routing_number: string | null;
  shared_account: boolean; paisa: number; open_due_paisa: number; status: 'pending' | 'approved'; due_on: string; payable_now: boolean; created_at: string;
};
type Item = Row | AppRow;
type Action = { row: Item; action: 'approved' | 'paid' | 'rejected'; method: string | null; reference: string | null; reason: string };

const METHODS = { bkash: 'bKash', nagad: 'Nagad', rocket: 'Rocket', bank: 'ব্যাংক' } as const;
const TRX = /^[A-Za-z0-9]{4,40}$/;
const CASH_REJECT = ['পেমেন্ট পাওয়া যায়নি', 'লেনদেনের তথ্য মেলেনি', 'ব্যবহারকারীর অনুরোধে'];
const APP_REJECT = ['উত্তোলনের তথ্য মেলেনি', 'ব্যবহারকারীর অনুরোধে'];
const isApp = (r: Item): r is AppRow => 'payable_now' in r;
const isDue = (due: string | null) => !due || due <= new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Dhaka' }).format(new Date());

/**
 * Deposit wallet, wallet withdrawals and App payouts. Same server functions and rules as the admin website
 * (due day, KYC, suspended account). Wallet adjustment is NOT in this app.
 */
export function Money() {
  const { can } = useAdmin();
  const manage = can('payouts.manage');
  const [kind, setKind] = useState<Kind>('deposit');
  const [rows, setRows] = useState<Item[]>([]);
  const [kycRequired, setKycRequired] = useState(false);
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');
  const [busy, setBusy] = useState(true);
  const [pick, setPick] = useState<Item | null>(null);
  const [confirm, setConfirm] = useState<Action | null>(null);

  const load = useCallback(async () => {
    setBusy(true);
    if (kind === 'app') {
      const [pending, approved, settings] = await Promise.all([
        supabase.rpc('admin_payout_requests', { p_status: 'pending', p_offset: 0 }),
        supabase.rpc('admin_payout_requests', { p_status: 'approved', p_offset: 0 }),
        supabase.rpc('admin_payout_settings'),
      ]);
      setBusy(false);
      if (pending.error || approved.error) { setError('তালিকা লোড হয়নি।'); return; }
      setError('');
      setKycRequired(Boolean((settings.data as { kyc_required?: boolean } | null)?.kyc_required));
      setRows([...((pending.data ?? []) as AppRow[]), ...((approved.data ?? []) as AppRow[])]);
      return;
    }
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
      <Text style={{ fontSize: 26, fontWeight: '800', color: colors.text, paddingHorizontal: 4, paddingTop: 4 }}>টাকা</Text>
      <View style={{ flexDirection: 'row', gap: 6 }}>
        {([['deposit', 'ডিপোজিট'], ['withdrawal', 'উইথড্র'], ['app', 'অ্যাপ পেআউট']] as const).map(([k, label]) => (
          <Btn key={k} label={label} kind={kind === k ? 'primary' : 'outline'} style={{ flex: 1, paddingHorizontal: 4 }}
            onPress={() => { setKind(k); setOk(''); setRows([]); }} />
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
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Avatar name={item.nickname ?? '?'} seed={'user_id' in item ? item.user_id : item.id} size={42} />
              <Text style={{ flex: 1, fontWeight: '800', fontSize: 16, color: colors.text }} numberOfLines={1}>{item.nickname ?? ('user_id' in item ? item.user_id.slice(0, 8) : '')}</Text>
              <TakaIcon color={colors.brand} size={22} />
            </View>
            <Text style={{ fontSize: 24, fontWeight: '800', color: colors.brandDark }}>{taka(item.paisa)}</Text>
            <Text style={{ color: colors.muted, fontSize: 12 }}>{formatDateTime(item.created_at)}</Text>
            {isApp(item) ? <AppDetails r={item} kycRequired={kycRequired} /> : (
              <>
                {item.account ? <Text style={{ color: colors.text }}>{item.method ? METHODS[item.method] : ''} · {item.account}</Text> : null}
                {item.due_on ? <Text style={{ color: colors.muted, fontSize: 12 }}>পেমেন্টের তারিখ: {item.due_on}{isDue(item.due_on) ? '' : ' (এখনও হয়নি)'}</Text> : null}
              </>
            )}
          </Card>
        )} />
      {pick ? <Decide row={pick} kind={kind} kycRequired={kycRequired} onClose={() => setPick(null)}
        onNext={(a) => { setPick(null); setConfirm(a); }} /> : null}
      {confirm ? <Confirm a={confirm} kind={kind} onClose={() => setConfirm(null)}
        onDone={(text) => { setConfirm(null); setOk(text); void load(); }} /> : null}
    </View>
  );
}

function AppDetails({ r, kycRequired }: { r: AppRow; kycRequired: boolean }) {
  return (
    <>
      <Text style={{ color: colors.text }}>{METHODS[r.method]} · {r.account_name} · {r.account_number}</Text>
      {r.method === 'bank' ? <Text style={{ color: colors.text, fontSize: 12 }}>{r.bank_name} · {r.branch} · রাউটিং {r.routing_number}</Text> : null}
      <Text style={{ color: colors.muted, fontSize: 12 }}>পেমেন্টের তারিখ: {r.due_on}{r.payable_now ? '' : ' (এখনও হয়নি)'} · {r.status === 'approved' ? 'অনুমোদিত' : 'অপেক্ষমাণ'}</Text>
      {r.open_due_paisa > 0 ? <Text style={{ color: colors.danger, fontSize: 12 }}>বুকিং বাকি: {taka(r.open_due_paisa)}</Text> : null}
      {r.blocked ? <Text style={{ color: colors.danger, fontWeight: '700' }}>অ্যাকাউন্ট সাসপেন্ড</Text> : null}
      {r.shared_account ? <Text style={{ color: colors.danger, fontSize: 12 }}>এই নম্বর আরেকজন শ্রোতাও ব্যবহার করছেন</Text> : null}
      <Text style={{ color: r.kyc_verified ? colors.brandDark : kycRequired ? colors.danger : colors.muted, fontSize: 12 }}>
        {r.kyc_verified ? 'পরিচয় যাচাই আছে' : kycRequired ? 'পরিচয় যাচাই নেই (বাধ্যতামূলক)' : 'পরিচয় যাচাই নেই'}
      </Text>
    </>
  );
}

function Decide({ row, kind, kycRequired, onClose, onNext }: {
  row: Item; kind: Kind; kycRequired: boolean; onClose: () => void; onNext: (a: Action) => void;
}) {
  const [method, setMethod] = useState<'bkash' | 'nagad' | 'rocket'>('bkash');
  const [ref, setRef] = useState('');
  const [checked, setChecked] = useState(false);
  const [reject, setReject] = useState(false);
  const insets = useSafeAreaInsets();
  const app = isApp(row);
  const withdrawal = kind !== 'deposit';
  const dueOk = !withdrawal || (app ? row.payable_now : isDue((row as Row).due_on));
  const kycOk = !app || row.kyc_verified || !kycRequired;
  const canPay = dueOk && kycOk && !(app && row.blocked);
  const valid = TRX.test(ref.trim()) && checked && canPay;
  const target = app ? `${METHODS[row.method]} · ${row.account_name} · ${row.account_number}` : (row as Row).account ? `${(row as Row).method ? METHODS[(row as Row).method!] : ''} · ${(row as Row).account}` : '';
  const go = (action: Action['action'], reason: string, method2: string | null = null, reference: string | null = null) =>
    onNext({ row, action, method: method2, reference, reason });
  return (
    <Modal transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: '#0008' }}>
        <ScrollView style={{ maxHeight: '90%', backgroundColor: colors.card, borderTopLeftRadius: 20, borderTopRightRadius: 20 }} contentContainerStyle={{ padding: 16, paddingBottom: 16 + insets.bottom, gap: 10 }}>
          <Text style={{ fontWeight: '800', fontSize: 18 }}>{row.nickname ?? ''} · {taka(row.paisa)}</Text>
          {app ? <AppDetails r={row} kycRequired={kycRequired} /> : null}
          {reject ? (
            <>
              <Text style={{ color: colors.muted }}>বাতিলের কারণ বেছে নিন{withdrawal ? ' (টাকা ওয়ালেটে ফেরত যাবে)' : ''}:</Text>
              {(app ? APP_REJECT : CASH_REJECT).map((r) => <Btn key={r} label={r} kind="outline" onPress={() => go('rejected', r)} />)}
            </>
          ) : (
            <>
              {kind === 'deposit' ? (
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  {(['bkash', 'nagad', 'rocket'] as const).map((m) => (
                    <Btn key={m} label={METHODS[m]} kind={method === m ? 'primary' : 'outline'} style={{ flex: 1 }} onPress={() => setMethod(m)} />
                  ))}
                </View>
              ) : <Text>{target}</Text>}
              {app && row.status === 'pending' ? (
                <Btn label="তথ্য যাচাই করে অনুমোদন (আগে)" kind="outline" disabled={!kycOk || row.blocked}
                  onPress={() => go('approved', 'উত্তোলনের তথ্য যাচাই করা হয়েছে')} />
              ) : null}
              <TextInput accessibilityLabel="TrxID" value={ref} onChangeText={setRef} autoCapitalize="characters" maxLength={40}
                placeholder="Transaction ID (ইংরেজি অক্ষর/সংখ্যা)"
                style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 14, paddingHorizontal: 12, minHeight: 46 }} />
              <Pressable onPress={() => setChecked(!checked)} style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
                <View style={{ width: 24, height: 24, borderRadius: 7, borderWidth: 2, borderColor: colors.brand, backgroundColor: checked ? colors.brand : 'transparent', alignItems: 'center', justifyContent: 'center' }}>{checked ? <CheckIcon size={14} color={colors.white} /> : null}</View>
                <Text style={{ flex: 1 }}>{withdrawal ? 'ঠিক পরিমাণ টাকা ওই অ্যাকাউন্টে পাঠিয়েছি' : 'ঠিক পরিমাণ টাকা পেমেন্ট অ্যাপে পেয়েছি'}</Text>
              </Pressable>
              {!dueOk ? <Note tone="error" text="এই উইথড্রর পেমেন্টের তারিখ এখনও হয়নি।" /> : null}
              {!kycOk ? <Note tone="error" text="পরিচয় যাচাই ছাড়া এই পেআউট হবে না।" /> : null}
              <Btn label={withdrawal ? 'পাঠানো হয়েছে — পরের ধাপ' : 'অনুমোদন — পরের ধাপ'} disabled={!valid}
                onPress={() => go(withdrawal ? 'paid' : 'approved',
                  kind === 'deposit' ? 'পেমেন্ট যাচাই করা হয়েছে' : app ? 'টাকা পাঠানো হয়েছে' : 'উত্তোলনের টাকা পাঠানো হয়েছে',
                  kind === 'deposit' ? method : null, ref.trim())} />
              <Btn label="বাতিল করুন" kind="danger" onPress={() => setReject(true)} />
            </>
          )}
          <Btn label="ফিরে যান" kind="outline" onPress={onClose} />
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** Last check before money moves: name, amount and the account number shown again, one button to confirm. */
function Confirm({ a, kind, onClose, onDone }: { a: Action; kind: Kind; onClose: () => void; onDone: (text: string) => void }) {
  const insets = useSafeAreaInsets();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const reject = a.action === 'rejected';
  const row = a.row;
  async function go() {
    setBusy(true); setError('');
    const call = isApp(row)
      ? a.action === 'approved' ? supabase.rpc('admin_payout_approve', { p_id: row.id, p_reason: a.reason })
        : a.action === 'paid' ? supabase.rpc('admin_payout_mark_paid', { p_id: row.id, p_ref: a.reference, p_reason: a.reason })
          : supabase.rpc('admin_payout_reject', { p_id: row.id, p_reason: a.reason })
      : supabase.rpc('admin_review_cash_checked', { p_id: row.id, p_action: a.action, p_method: a.method, p_ref: a.reference, p_reason: a.reason });
    const { error: e } = await call;
    setBusy(false);
    if (e) {
      setError(/already processed/i.test(e.message) ? 'এটি আগেই প্রক্রিয়া হয়েছে।'
        : /not due/i.test(e.message) ? 'পেমেন্টের তারিখ এখনও হয়নি।'
          : /KYC/i.test(e.message) ? 'পরিচয় যাচাই লাগবে।'
            : /already used/i.test(e.message) ? 'এই TrxID আগেই ব্যবহার হয়েছে।' : 'নিশ্চিত হয়নি। পরিমাণ, তারিখ ও TrxID দেখুন।');
      return;
    }
    onDone(reject ? 'রিকুয়েস্ট বাতিল হয়েছে।' : a.action === 'approved' && isApp(row) ? 'অনুমোদন হয়েছে।' : kind === 'deposit' ? 'ওয়ালেটে টাকা যোগ হয়েছে।' : 'পেমেন্ট রেকর্ড হয়েছে।');
  }
  const title = reject ? 'বাতিল করবেন?' : kind === 'deposit' ? 'ডিপোজিট অনুমোদন করবেন?'
    : a.action === 'approved' ? 'পেআউট অনুমোদন করবেন?' : 'পেমেন্ট হয়েছে বলে রেকর্ড করবেন?';
  return (
    <Modal transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'center', padding: 20, paddingBottom: 20 + insets.bottom, backgroundColor: '#0008' }}>
        <View style={{ backgroundColor: colors.card, padding: 18, borderRadius: 24, gap: 10 }}>
          <Text style={{ fontWeight: '800', fontSize: 18 }}>{title}</Text>
          <Text style={{ fontSize: 16 }}>{row.nickname}</Text>
          <Text style={{ fontSize: 26, fontWeight: '800', color: colors.brandDark }}>{taka(row.paisa)}</Text>
          {isApp(row) ? <Text>{METHODS[row.method]} · {row.account_name} · {row.account_number}</Text>
            : (row as Row).account ? <Text>{(row as Row).method ? METHODS[(row as Row).method!] : ''} · {(row as Row).account}</Text> : null}
          {a.reference ? <Text>TrxID {a.reference.toUpperCase()}</Text> : null}
          {reject ? <Text style={{ color: colors.muted }}>কারণ: {a.reason}</Text> : null}
          {!reject && kind === 'deposit' ? <Text style={{ color: colors.muted }}>ব্যবহারকারীর ওয়ালেটে {taka(row.paisa)} যোগ হবে।</Text> : null}
          {error ? <Note tone="error" text={error} /> : null}
          <Btn label="নিশ্চিত" kind={reject ? 'danger' : 'primary'} busy={busy} onPress={() => void go()} />
          <Btn label="ফিরে যান" kind="outline" disabled={busy} onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}
