import { CategoryEditor } from '../v3-screens';
import { pickPhoto } from '../photo-picker';
import { useCallback, useEffect, useState } from 'react';
import { Image, Pressable, Text, View } from 'react-native';
import { parseTaka } from '@opurnota/shared-core';
import { useSignedIn } from '../auth';
import { formatDateTime, taka } from '../format';
import { useNav } from '../nav';
import { colors } from '../theme';
import { Banner, Button, Card, Chip, ChipRow, Field, H2, P, Row, Screen } from '../ui';
import {
  PAYOUT_MIN_PAISA, checkPayout, getPayoutAdapter,
  type KycRecord, type ListenerPublicProfile, type PayoutAccount, type PayoutMethod, type PayoutRequest,
} from './adapter';

const DemoNote = () => <Banner tone="info" text="এটি পরীক্ষামূলক সংস্করণ। এখানের তথ্য ফোনেই থাকে, আসল টাকা বা আসল যাচাই হয় না।" />;

const kycLabel: Record<KycRecord['status'], string> = {
  not_submitted: 'জমা দেওয়া হয়নি', pending: 'যাচাই চলছে', verified: 'যাচাই সম্পন্ন', rejected: 'বাতিল হয়েছে',
};
const methodLabel: Record<PayoutMethod, string> = { bkash: 'বিকাশ', nagad: 'নগদ', bank: 'ব্যাংক' };
const requestLabel: Record<PayoutRequest['status'], string> = { pending: 'অপেক্ষমাণ', approved: 'অনুমোদিত', paid: 'পাঠানো হয়েছে', rejected: 'বাতিল', cancelled: 'আপনি বাতিল করেছেন' };

async function pickImage(camera: boolean) {
  return (await pickPhoto(camera))?.uri ?? null;
}

function PhotoSlot({ label, uri, onPick, camera = false }: { label: string; uri: string | null; onPick: (uri: string) => void; camera?: boolean }) {
  return (
    <View style={{ flex: 1, gap: 6 }}>
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => void pickImage(camera).then((u) => { if (u) onPick(u); })}
      style={{ flex: 1, minHeight: 110, borderRadius: 14, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
      {uri ? <Image source={{ uri }} style={{ width: '100%', height: 110 }} resizeMode="cover" /> : <Text style={{ color: colors.brandDark, fontWeight: '700', textAlign: 'center', padding: 8 }}>{label}</Text>}
    </Pressable>
    <Button label="গ্যালারি থেকে নিন" variant="outline" onPress={() => void pickImage(false).then(u => { if (u) onPick(u); })} />
    {!camera && <Button label="ক্যামেরা দিয়ে নিন" variant="outline" onPress={() => void pickImage(true).then(u => { if (u) onPick(u); })} />}
    </View>
  );
}

/** Listener KYC with NID (platform rule: no payout without KYC). */
export function KycScreen() {
  const { profile } = useSignedIn();
  const nav = useNav();
  const adapter = getPayoutAdapter();
  const [kyc, setKyc] = useState<KycRecord | null>(null);
  const [form, setForm] = useState({ fullName: '', nidNumber: '', dateOfBirth: '', nidFrontUri: null as string | null, nidBackUri: null as string | null, selfieUri: null as string | null });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => setKyc(await adapter.getKyc(profile.id)), [adapter, profile.id]);
  useEffect(() => { void load(); }, [load]);

  const submit = async () => {
    setBusy(true); setError('');
    try { setKyc(await adapter.submitKyc(profile.id, form)); } catch (e) { setError(e instanceof Error ? e.message : 'জমা দেওয়া যায়নি।'); }
    setBusy(false);
  };

  const canSubmit = kyc && (kyc.status === 'not_submitted' || kyc.status === 'rejected');
  return (
    <Screen title="পরিচয় যাচাই (KYC)" onBack={() => nav.back()} onRefresh={() => void load()}>
      {'serverKyc' in adapter
        ? <Banner tone="info" text="পরীক্ষামূলক সার্ভার: নাম, জন্ম তারিখ ও NID-এর শেষ ৪ সংখ্যা অ্যাডমিনের কাছে যাবে। ছবি এখনো পাঠানো হয় না।" />
        : <DemoNote />}
      <Card>
        <Row left="অবস্থা" right={kyc ? kycLabel[kyc.status] : '…'} />
        {kyc?.status === 'rejected' && kyc.rejectReason ? <Banner text={kyc.rejectReason} /> : null}
        <P soft small>আয় তুলতে পরিচয় যাচাই লাগবে। আপনার NID তথ্য শুধু অ্যাডমিন যাচাইয়ের জন্য দেখবেন, অতিথিরা দেখতে পাবেন না।</P>
      </Card>
      {canSubmit && (
        <Card>
          <Field label="NID অনুযায়ী পুরো নাম" value={form.fullName} onChangeText={(v) => setForm({ ...form, fullName: v })} />
          <Field label="NID নম্বর" value={form.nidNumber} onChangeText={(v) => setForm({ ...form, nidNumber: v.replace(/\D/g, '') })} keyboardType="number-pad" maxLength={17} />
          <Field label="জন্ম তারিখ (YYYY-MM-DD)" value={form.dateOfBirth} onChangeText={(v) => setForm({ ...form, dateOfBirth: v })} placeholder="1995-04-21" maxLength={10} />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <PhotoSlot label="NID সামনের ছবি" uri={form.nidFrontUri} onPick={(u) => setForm({ ...form, nidFrontUri: u })} camera />
            <PhotoSlot label="NID পেছনের ছবি" uri={form.nidBackUri} onPick={(u) => setForm({ ...form, nidBackUri: u })} camera />
          </View>
          <PhotoSlot label="নিজের সেলফি" uri={form.selfieUri} onPick={(u) => setForm({ ...form, selfieUri: u })} camera />
          {error ? <Banner text={error} /> : null}
          <Button label="যাচাইয়ের জন্য জমা দিন" onPress={() => void submit()} busy={busy} />
        </Card>
      )}
    </Screen>
  );
}

const BN_MONTHS = ['জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'];
const bnNum = (n: number) => String(n).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)] ?? d);
/** Same rule as the server function support_private.next_payout_day (10th, 20th, 30th or month end). */
function nextPayoutLabel(): string {
  const dhaka = new Date(Date.now() + 6 * 3600 * 1000);
  const y = dhaka.getUTCFullYear(); const m = dhaka.getUTCMonth(); const d = dhaka.getUTCDate();
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const third = Math.min(30, last);
  let ty = y; let tm = m; let td: number;
  if (d < 10) td = 10; else if (d < 20) td = 20; else if (d < third) td = third;
  else { td = 10; tm = m + 1; if (tm > 11) { tm = 0; ty = y + 1; } }
  return `${bnNum(td)} ${BN_MONTHS[tm]}`;
}

/** Listener payout: accounts (bKash / Nagad / bank), request gated on KYC, due shown and kept back. */
export function PayoutScreen() {
  const { profile } = useSignedIn();
  const nav = useNav();
  const adapter = getPayoutAdapter();
  const [kyc, setKyc] = useState<KycRecord | null>(null);
  const [accounts, setAccounts] = useState<PayoutAccount[]>([]);
  const [requests, setRequests] = useState<PayoutRequest[]>([]);
  const [balances, setBalances] = useState<{ availablePaisa: number; duePaisa: number; kycRequired?: boolean }>({ availablePaisa: 0, duePaisa: 0 });
  const [adding, setAdding] = useState<Omit<PayoutAccount, 'id'> | null>(null);
  const [accountId, setAccountId] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [k, a, r, b] = await Promise.all([adapter.getKyc(profile.id), adapter.listAccounts(profile.id), adapter.listRequests(profile.id), adapter.getBalances(profile.id)]);
    setKyc(k); setAccounts(a); setRequests(r); setBalances(b);
    setAccountId((cur) => cur ?? a[0]?.id ?? null);
  }, [adapter, profile.id]);
  useEffect(() => { void load(); }, [load]);

  const saveAccount = async () => {
    if (!adding) return;
    setError(''); setNotice('');
    try { const saved = await adapter.saveAccount(profile.id, adding); setAdding(null); setAccountId(saved.id); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : 'সেভ করা যায়নি।'); }
  };

  const paisa = parseTaka(amount);
  const blocker = kyc ? checkPayout({ kyc: kyc.status, availablePaisa: balances.availablePaisa, duePaisa: balances.duePaisa, amountPaisa: paisa, hasAccount: Boolean(accountId), kycRequired: balances.kycRequired }) : '…';
  const request = async () => {
    if (!accountId || paisa === null) return;
    setBusy(true); setError(''); setNotice('');
    try { await adapter.requestPayout(profile.id, accountId, paisa); setAmount(''); setNotice('রিকোয়েস্ট পাঠানো হয়েছে। অ্যাডমিন অনুমোদনের পর টাকা পাঠানো হবে।'); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : 'রিকোয়েস্ট পাঠানো যায়নি।'); }
    setBusy(false);
  };

  return (
    <Screen title="আয় উত্তোলন" subtitle="বিকাশ, নগদ বা ব্যাংকে" onBack={() => nav.back()} onRefresh={() => void load()}>
      <DemoNote />
      <Card dark>
        <P light bold>তোলা যাবে</P>
        <Text style={{ color: colors.white, fontSize: 32, fontWeight: '800' }}>{taka(Math.max(0, balances.availablePaisa - balances.duePaisa))}</Text>
        {balances.duePaisa > 0 ? <P light small>{`বকেয়া ${taka(balances.duePaisa)} (নো-শো জরিমানা) আগে কেটে রাখা হবে। পরের আয় থেকেও বকেয়া আদায় হয়।`}</P> : null}
      </Card>
      {kyc && kyc.status !== 'verified' && balances.kycRequired && (
        <Card>
          <P bold>{`পরিচয় যাচাই: ${kycLabel[kyc.status]}`}</P>
          <P soft small>যাচাই শেষ না হলে টাকা তোলা যাবে না।</P>
          <Button label="KYC দিন / দেখুন" onPress={() => nav.push({ name: 'kyc' })} />
        </Card>
      )}

      <Card>
        <H2>পেমেন্ট অ্যাকাউন্ট</H2>
        {accounts.map((a) => (
          <Pressable key={a.id} accessibilityRole="radio" accessibilityLabel={methodLabel[a.method] + " " + a.accountNumber} accessibilityState={{ selected: accountId === a.id }} onPress={() => setAccountId(a.id)}>
            <Row left={`${accountId === a.id ? '● ' : '○ '}${methodLabel[a.method]} · ${a.accountNumber}`} sub={a.method === 'bank' ? `${a.accountName} · ${a.bankName} (${a.branch})` : a.accountName} />
          </Pressable>
        ))}
        {accounts.length > 0 ? <P soft small>পেমেন্ট নম্বর পরিবর্তন করতে সাপোর্টে যোগাযোগ করুন।</P> : adding ? (
          <View style={{ gap: 8 }}>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {(['bkash', 'nagad', 'bank'] as PayoutMethod[]).map((m) => <Chip key={m} label={methodLabel[m]} active={adding.method === m} onPress={() => setAdding({ ...adding, method: m })} />)}
            </View>
            <Field label="অ্যাকাউন্টের নাম" value={adding.accountName} onChangeText={(v) => setAdding({ ...adding, accountName: v })} />
            <Field label={adding.method === 'bank' ? 'অ্যাকাউন্ট নম্বর' : 'মোবাইল নম্বর'} value={adding.accountNumber} onChangeText={(v) => setAdding({ ...adding, accountNumber: v.replace(/\D/g, '') })} keyboardType="number-pad" maxLength={20} />
            {adding.method === 'bank' && (
              <>
                <Field label="ব্যাংকের নাম" value={adding.bankName ?? ''} onChangeText={(v) => setAdding({ ...adding, bankName: v })} />
                <Field label="শাখা" value={adding.branch ?? ''} onChangeText={(v) => setAdding({ ...adding, branch: v })} />
                <Field label="রাউটিং নম্বর" value={adding.routingNumber ?? ''} onChangeText={(v) => setAdding({ ...adding, routingNumber: v.replace(/\D/g, '') })} keyboardType="number-pad" maxLength={9} />
              </>
            )}
            <Button label="অ্যাকাউন্ট সেভ করুন" onPress={() => void saveAccount()} />
            <Button label="বাতিল" variant="outline" onPress={() => setAdding(null)} />
          </View>
        ) : <Button label="+ অ্যাকাউন্ট যোগ করুন" variant="outline" onPress={() => setAdding({ method: 'bkash', accountName: '', accountNumber: '' })} />}
      </Card>

      <Card>
        <H2>উত্তোলনের নিয়ম</H2>
        <P small>{'• পেমেন্ট মাসে তিনবার হয়: প্রতি মাসের ১০, ২০ ও ৩০ তারিখে (ফেব্রুয়ারিতে মাসের শেষ দিন)।'}</P>
        <P small>{'• ১-৯ তারিখের রিকোয়েস্ট ১০ তারিখে, ১০-১৯ তারিখের রিকোয়েস্ট ২০ তারিখে, ২০-২৯ তারিখের রিকোয়েস্ট ৩০ তারিখে পাবেন।'}</P>
        <P small>{'• ৩০ ও ৩১ তারিখের রিকোয়েস্ট পরের মাসের ১০ তারিখে পাবেন।'}</P>
        <P small bold>{`• আজ রিকোয়েস্ট দিলে পেমেন্ট হবে ${nextPayoutLabel()}।`}</P>
        <P small>{'• কমপক্ষে ৳১০০ এবং একবারে সর্বোচ্চ ৳৫০,০০০ তোলা যাবে।'}</P>
        <P small>{'• একসাথে সর্বোচ্চ ৩টি রিকোয়েস্ট অপেক্ষমাণ রাখা যাবে। একটি শেষ হলে নতুন রিকোয়েস্ট দিতে পারবেন।'}</P>
        <P small>{'• রিকোয়েস্ট দিলেই টাকা ব্যালেন্স থেকে কেটে আলাদা রাখা হয়। অ্যাডমিন বাতিল করলে পুরো টাকা ফেরত আসে।'}</P>
        <P small>{'• পেমেন্টের দিনে অ্যাডমিন আপনার দেওয়া নম্বরে টাকা পাঠিয়ে চ্যাটে জানাবেন।'}</P>
      </Card>

      <Card>
        <H2>টাকা তুলুন</H2>
        <Field label="পরিমাণ (টাকা)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder={String(PAYOUT_MIN_PAISA / 100)} />
        {amount && blocker ? <P soft small>{blocker}</P> : null}
        {error ? <Banner text={error} /> : null}
        {notice ? <Banner tone="success" text={notice} /> : null}
        <Button label="রিকোয়েস্ট পাঠান" onPress={() => void request()} disabled={Boolean(blocker)} busy={busy} />
      </Card>

      {requests.length > 0 && (
        <Card>
          <H2>রিকোয়েস্টের ইতিহাস</H2>
          {requests.map((r) => <Row key={r.id} left={taka(r.amountPaisa)} sub={formatDateTime(new Date(r.createdAt).toISOString())} right={requestLabel[r.status]} />)}
        </Card>
      )}
    </Screen>
  );
}

/** Listener public profile: photo, bio, hobbies. Admin reviews before guests see changes. */
export function ListenerProfileEditor() {
  const { profile } = useSignedIn();
  const nav = useNav();
  const adapter = getPayoutAdapter();
  const [data, setData] = useState<ListenerPublicProfile | null>(null);
  const [hobby, setHobby] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => { void adapter.getProfile(profile.id).then(setData); }, [adapter, profile.id]);
  if (!data) return <Screen title="আমার পরিচিতি" onBack={() => nav.back()}><P soft>লোড হচ্ছে…</P></Screen>;

  const save = async () => {
    setError(''); setNotice('');
    try { setData(await adapter.saveProfile(profile.id, { photoUri: data.photoUri, bio: data.bio, hobbies: data.hobbies })); setNotice('জমা হয়েছে। অ্যাডমিন দেখে অনুমোদন দিলে অতিথিরা দেখতে পাবেন।'); }
    catch (e) { setError(e instanceof Error ? e.message : 'সেভ করা যায়নি।'); }
  };
  const addHobby = () => {
    const h = hobby.trim();
    if (h && !data.hobbies.includes(h)) setData({ ...data, hobbies: [...data.hobbies, h] });
    setHobby('');
  };

  return (
    <Screen title="আমার পরিচিতি" subtitle="অতিথিরা যা দেখবেন" onBack={() => nav.back()}>
      <DemoNote />
      <Card style={{ borderLeftWidth: 4, borderLeftColor: colors.brand }}>
        <H2>প্রোফাইল ছবি</H2>
        <P soft small>নিজের আসল ছবি দিন। অন্যের বা AI দিয়ে বানানো ছবি দেওয়া যাবে না।</P>
        <View style={{ width: 140 }}><PhotoSlot label="ছবি বাছুন" uri={data.photoUri} onPick={(u) => setData({ ...data, photoUri: u })} /></View>
      </Card>
      <Card>
        <H2>পরিচিতি ও শখ</H2>
        <Field label="পরিচিতি (সর্বোচ্চ ৩০০ অক্ষর)" value={data.bio} onChangeText={(v) => setData({ ...data, bio: v })} multiline maxLength={300} />
        <P soft small>ফোন নম্বর, লিংক বা ইমেইল দেবেন না।</P>
        <P bold>শখ</P>
        <ChipRow gap={8}>
          {data.hobbies.map((h) => <Chip key={h} label={`${h} ✕`} active onPress={() => setData({ ...data, hobbies: data.hobbies.filter((x) => x !== h) })} />)}
        </ChipRow>
        <Field label="নতুন শখ" value={hobby} onChangeText={setHobby} onSubmitEditing={addHobby} maxLength={30} />
        <Button label="শখ যোগ করুন" variant="outline" onPress={addHobby} disabled={!hobby.trim()} />
      </Card>
      <CategoryEditor />
      {error ? <Banner text={error} /> : null}
      {notice ? <Banner tone="success" text={notice} /> : null}
      <Button label="জমা দিন" onPress={() => void save()} />
    </Screen>
  );
}
