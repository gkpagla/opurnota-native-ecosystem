import { type ComponentRef, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Platform, Text, View } from 'react-native';
import { parseTaka } from '@opurnota/shared-core';
import { useSignedIn } from '../auth';
import { randomId } from '../supabase';
import { colors } from '../theme';
import { Banner, Button, Card, Chip, Field, H2, P, ScrollCtx } from '../ui';

export type PayNumber = { method: 'bkash' | 'nagad' | 'rocket'; number: string };
const names = { bkash: 'বিকাশ', nagad: 'নগদ', rocket: 'রকেট' } as const;
const WAIT_MS = 5 * 60_000;

/** Web only, free, runs in the user's browser: reads the Transaction ID from a payment screenshot. Never credits by itself. */
async function readTrxFromImage(file: File): Promise<string | null> {
  const w = window as unknown as { Tesseract?: { recognize: (f: File, l: string) => Promise<{ data: { text: string } }> } };
  if (!w.Tesseract) {
    await new Promise<void>((ok, bad) => {
      const el = document.createElement('script');
      el.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
      el.onload = () => ok(); el.onerror = () => bad(new Error('load'));
      document.head.appendChild(el);
    });
  }
  const { data } = await w.Tesseract!.recognize(file, 'eng');
  const text = data.text.replace(/[ \t]+/g, ' ');
  const labelled = text.match(/(?:TrxID|Trx\s*ID|Transaction\s*ID|TxnID|Txn\s*ID)\s*[:\-]?\s*([A-Z0-9]{6,20})/i);
  if (labelled?.[1]) return labelled[1].toUpperCase();
  const loose = (text.match(/\b(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{8,12}\b/g) ?? []);
  return loose[0] ?? null;
}

/** Guest "Add money" when auto payment is ON: send money, give the Transaction ID, wait. Only shown while admin has auto ON. */
export function PayAutoCard({ numbers, onDone }: { numbers: PayNumber[]; onDone: () => void }) {
  const { supabase } = useSignedIn();
  const methods = Array.from(new Set(numbers.map((n) => n.method)));
  const [method, setMethod] = useState<PayNumber['method'] | ''>(methods.length === 1 ? methods[0]! : '');   // never preselected when there is a choice
  const [amount, setAmount] = useState('');
  const [trx, setTrx] = useState('');
  const [from, setFrom] = useState('');
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState('');
  const [req, setReq] = useState<{ id: string; at: number } | undefined>();
  const [state, setState] = useState<'form' | 'waiting' | 'late' | 'done' | 'rejected'>('form');
  const attempt = useRef<string | undefined>(undefined);
  const made = useRef<number | undefined>(undefined);   // amount (paisa) of the request already created for this attempt: a retry never creates a second, empty one
  const scroll = useContext(ScrollCtx);
  const [errs, setErrs] = useState<{ method?: string; amount?: string; trx?: string; from?: string }>({});
  const refs = { method: useRef<ComponentRef<typeof View>>(null), amount: useRef<ComponentRef<typeof View>>(null), trx: useRef<ComponentRef<typeof View>>(null), from: useRef<ComponentRef<typeof View>>(null) };
  const clear = (k: keyof typeof errs) => setErrs((e) => (e[k] ? { ...e, [k]: undefined } : e));

  // Check ONLY while a request is waiting and this screen is open (every 15 s, stops at done/rejected).
  const check = useCallback(async () => {
    if (!req) return;
    const { data } = await supabase.from('cash_requests').select('status').eq('id', req.id).maybeSingle();
    if (data?.status === 'approved') { setState('done'); onDone(); }
    else if (data?.status === 'rejected') setState('rejected');
    else if (Date.now() - req.at > WAIT_MS) setState('late');
  }, [req, supabase, onDone]);
  useEffect(() => {
    if (!req || state === 'done' || state === 'rejected') return;
    const t = setInterval(() => void check(), 15_000);
    return () => clearInterval(t);
  }, [req, state, check]);

  const lock = useRef(false);   // blocks a fast double tap before the busy state shows
  async function submit() {
    if (busy || lock.current) return;
    const value = parseTaka(amount);
    const id = trx.trim().toUpperCase();
    const bad: typeof errs = {};
    if (!method) bad.method = 'মাধ্যম বেছে নিন (বিকাশ / নগদ / রকেট)।';
    if (value === null || value < 1 || value > 100000000) bad.amount = 'কত টাকা পাঠিয়েছেন তা লিখুন।';
    if (!id) bad.trx = 'ট্রানজেকশন আইডি লিখুন।';
    else if (!/^[A-Z0-9]{6,20}$/.test(id)) bad.trx = 'ট্রানজেকশন আইডি সঠিকভাবে লিখুন (ইংরেজি অক্ষর ও সংখ্যা)।';
    else if (/^(\+?88)?01\d{9}$/.test(id)) bad.trx = 'এটি ফোন নম্বর, ট্রানজেকশন আইডি নয়। মেসেজে থাকা TrxID / Txn ID লিখুন।';
    else if (method) {
      const shape: PayNumber['method'] | '' = /^\d+$/.test(id) ? 'rocket' : id.length === 8 ? 'nagad' : id.length === 10 ? 'bkash' : '';
      if (shape && shape !== method) bad.trx = `এই আইডি দেখে ${names[shape]}-এর মনে হচ্ছে, কিন্তু আপনি ${names[method]} বেছেছেন। সঠিক মাধ্যম বেছে নিন।`;
    }
    let num = from.replace(/[০-৯]/g, (c) => String('০১২৩৪৫৬৭৮৯'.indexOf(c))).replace(/\D/g, '');
    if (num.length > 12 && num.startsWith('88')) num = num.slice(2);
    if (method) {
      const okNum = method === 'rocket' ? /^01\d{9,10}$/.test(num) : /^01\d{9}$/.test(num);   // Rocket accounts can have 12 digits
      if (!okNum) bad.from = `যে নম্বর থেকে টাকা পাঠিয়েছেন সেটি লিখুন (${method === 'rocket' ? '১১ বা ১২' : '১১'} সংখ্যা)।`;
    } else if (!num) bad.from = 'যে নম্বর থেকে টাকা পাঠিয়েছেন সেটি লিখুন।';
    setErrs(bad);
    const first = (['method', 'amount', 'trx', 'from'] as const).find((k) => bad[k]);
    if (first || value === null || !method) { setError(''); if (first) setTimeout(() => scroll?.reveal(refs[first].current), 50); return; }
    if (made.current !== undefined && made.current !== value) { attempt.current = undefined; made.current = undefined; }   // amount changed after a failed try: fresh request
    attempt.current ??= randomId();
    lock.current = true; setBusy(true); setError('');
    let r = '';
    try {
    if (made.current === undefined) {
      const r0 = await supabase.rpc('cash_request', { p_id: attempt.current, p_kind: 'deposit', p_paisa: value, p_method: null, p_account: null });
      if (r0.error) { throw new Error('req'); }
      made.current = value;
    }
    const res = await supabase.rpc('pay_submit_trx', { p_request: attempt.current, p_method: method, p_trx: id, p_from: num });
    r = String(res.data ?? '');
    if (res.error) throw new Error('trx');
    if (r === 'invalid') { setError('আইডি সঠিক নয়। দেখে আবার লিখুন।'); return; }
    if (r === 'bad_id') { setError('এই আইডি সঠিক নয়। ফোন নম্বর নয়, মেসেজে থাকা ট্রানজেকশন আইডি দিন এবং সঠিক মাধ্যম বেছে নিন।'); return; }
    if (r === 'need_number') { setError('যে নম্বর থেকে টাকা পাঠিয়েছেন, সেই নম্বর দিতে হবে।'); return; }
    if (r === 'used') { setError('এই আইডি আগেই ব্যবহার হয়েছে।'); return; }
    if (r === 'locked') { setError('অনেকবার ভুল হয়েছে। ১০ মিনিট পরে আবার চেষ্টা করুন।'); return; }
    } catch (e) { setError((e as Error).message === 'req' ? 'রিকোয়েস্ট পাঠানো যায়নি। ইন্টারনেট দেখে আবার চেষ্টা করুন।' : 'আইডি জমা হয়নি। ইন্টারনেট দেখে আবার চেষ্টা করুন।'); return; }
    finally { lock.current = false; setBusy(false); }
    setReq({ id: attempt.current, at: Date.now() });
    if (r === 'credited') { setState('done'); onDone(); } else setState('waiting');
  }
  async function pick() {
    if (Platform.OS !== 'web' || reading) return;
    const input = document.createElement('input');
    input.type = 'file'; input.accept = 'image/*';
    input.onchange = async () => {
      const f = input.files?.[0]; if (!f) return;
      setReading(true); setError('');
      try {
        const id = await readTrxFromImage(f);
        if (id) setTrx(id); else setError('স্ক্রিনশট থেকে আইডি পড়া যায়নি। আইডি নিজে লিখুন।');
      } catch { setError('স্ক্রিনশট পড়া যায়নি। আইডি নিজে লিখুন।'); }
      setReading(false);
    };
    input.click();
  }
  function again() { attempt.current = undefined; made.current = undefined; setReq(undefined); setTrx(''); setFrom(''); setAmount(''); setState('form'); }

  if (state === 'done') return <Card><H2>✅ টাকা যোগ হয়েছে</H2><P soft>আপনার ওয়ালেটে টাকা যোগ হয়ে গেছে।</P><Button label="আরও টাকা যোগ করুন" onPress={again} /></Card>;
  if (state === 'rejected') return <Card><H2>রিকোয়েস্ট বাতিল হয়েছে</H2><P soft>সমস্যা হলে সাপোর্টে জানান।</P><Button label="আবার চেষ্টা করুন" onPress={again} /></Card>;
  if (state === 'waiting' || state === 'late') return (
    <Card>
      <H2>{state === 'late' ? '⏳ একটু দেরি হচ্ছে' : '⏳ যাচাই করা হচ্ছে'}</H2>
      <P soft>{state === 'late'
        ? 'আপনার অনুরোধ আমাদের কাছে আছে। অ্যাডমিন দেখে টাকা যোগ করে দেবেন। আপনাকে নোটিফিকেশন দেওয়া হবে।'
        : 'আপনার ট্রানজেকশন আইডি পেয়েছি। পেজ বন্ধ করলেও সমস্যা নেই। টাকা যোগ হলে নোটিফিকেশন পাবেন।'}</P>
      <Banner tone="info" text="সাধারণত আইডি দেওয়ার ৫ মিনিটের মধ্যে টাকা যোগ হয়। SMS আসতে কখনও দেরি হয়।" />
    </Card>
  );
  const mine = method ? numbers.filter((n) => n.method === method) : [];
  return (
    <Card>
      <H2>টাকা যোগ করুন</H2>
      <P bold>১. মাধ্যম বেছে নিন</P>
      <View ref={refs.method} style={{ gap: 6 }}>
        <View style={[{ flexDirection: 'row', gap: 8 }, errs.method ? { borderWidth: 1, borderColor: colors.danger, borderRadius: 12, padding: 6 } : null]}>{methods.map((m) => <Chip key={m} label={names[m]} active={method === m} onPress={() => { setMethod(m); clear('method'); setErrs((e) => ({ ...e, trx: undefined, from: undefined })); }} />)}</View>
        {errs.method ? <Text style={{ color: colors.danger, fontSize: 13 }}>{errs.method}</Text> : null}
      </View>
      <P bold>২. এই নাম্বারে Send Money করুন</P>
      {!method && <P>আগে মাধ্যম বেছে নিন, তারপর নম্বর দেখা যাবে।</P>}
      {mine.map((n) => <Text key={n.number} selectable style={{ color: colors.text, fontSize: 22, fontWeight: '800' }}>{n.number}</Text>)}
      <View ref={refs.amount}><Field label="কত টাকা পাঠিয়েছেন" error={errs.amount} value={amount} onChangeText={(v) => { setAmount(v); clear('amount'); }} keyboardType="decimal-pad" placeholder="১০০" /></View>
      <P bold>৩. ট্রানজেকশন আইডি লিখুন</P>
      <View ref={refs.trx}><Field label="ট্রানজেকশন আইডি (TrxID)" error={errs.trx} value={trx} onChangeText={(v) => { setTrx(v.toUpperCase()); clear('trx'); }} autoCapitalize="characters" maxLength={20} placeholder="9K2L8M3P" /></View>
      {method && (<>
        <View ref={refs.from}><Field label={`যে ${names[method]} নম্বর থেকে টাকা পাঠিয়েছেন`} error={errs.from} value={from} onChangeText={(v) => { setFrom(v); clear('from'); }} keyboardType="phone-pad" maxLength={14} placeholder="01XXXXXXXXX" /></View>
        <Banner tone="info" text={`${names[method]}-এ টাকা পাঠালে ট্রানজেকশন আইডির সাথে যে নম্বর থেকে টাকা পাঠিয়েছেন, সেই নম্বরটিও অবশ্যই দিতে হবে। দুটি না দিলে টাকা যোগ হবে না।`} />
      </>)}
      {Platform.OS === 'web' && <Button label={reading ? 'স্ক্রিনশট পড়া হচ্ছে…' : 'স্ক্রিনশট থেকে আইডি নিন'} onPress={() => void pick()} busy={reading} />}
      <Banner tone="info" text="আইডি দেওয়ার পর সাধারণত ৫ মিনিটের মধ্যে টাকা যোগ হয়। যোগ হবে আপনার আসলে পাঠানো টাকা অনুযায়ী।" />
      <Button label="জমা দিন" onPress={() => void submit()} busy={busy} />
      {error ? <Banner text={error} /> : null}
    </Card>
  );
}
