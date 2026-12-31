import { useCallback, useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { parseTaka } from '@opurnota/shared-core';
import { useSignedIn } from '../auth';
import { randomId } from '../supabase';
import { colors } from '../theme';
import { Banner, Button, Card, Chip, Field, H2, P } from '../ui';

export type PayNumber = { method: 'bkash' | 'nagad' | 'rocket'; number: string };
const names = { bkash: 'বিকাশ', nagad: 'নগদ', rocket: 'রকেট' } as const;
const WAIT_MS = 5 * 60_000;

/** Guest "Add money" when auto payment is ON: send money, give the Transaction ID, wait. Only shown while admin has auto ON. */
export function PayAutoCard({ numbers, onDone }: { numbers: PayNumber[]; onDone: () => void }) {
  const { supabase } = useSignedIn();
  const methods = Array.from(new Set(numbers.map((n) => n.method)));
  const [method, setMethod] = useState<PayNumber['method']>(methods[0] ?? 'bkash');
  const [amount, setAmount] = useState('');
  const [trx, setTrx] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [req, setReq] = useState<{ id: string; at: number } | undefined>();
  const [state, setState] = useState<'form' | 'waiting' | 'late' | 'done' | 'rejected'>('form');
  const attempt = useRef<string | undefined>(undefined);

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

  async function submit() {
    if (busy) return;
    const value = parseTaka(amount);
    const id = trx.trim().toUpperCase();
    if (value === null || value < 1 || value > 100000000) { setError('টাকার পরিমাণ সঠিকভাবে লিখুন।'); return; }
    if (!/^[A-Z0-9]{6,20}$/.test(id)) { setError('ট্রানজেকশন আইডি সঠিকভাবে লিখুন (ইংরেজি অক্ষর ও সংখ্যা)।'); return; }
    attempt.current ??= randomId();
    setBusy(true); setError('');
    const made = await supabase.rpc('cash_request', { p_id: attempt.current, p_kind: 'deposit', p_paisa: value, p_method: null, p_account: null });
    if (made.error) { setBusy(false); setError('রিকোয়েস্ট পাঠানো যায়নি। আবার চেষ্টা করুন।'); return; }
    const res = await supabase.rpc('pay_submit_trx', { p_request: attempt.current, p_method: method, p_trx: id });
    setBusy(false);
    const r = String(res.data ?? '');
    if (res.error) { setError('আইডি জমা হয়নি। আবার চেষ্টা করুন।'); return; }
    if (r === 'invalid') { setError('আইডি সঠিক নয়। দেখে আবার লিখুন।'); return; }
    if (r === 'used') { setError('এই আইডি আগেই ব্যবহার হয়েছে।'); return; }
    if (r === 'locked') { setError('অনেকবার ভুল হয়েছে। ১০ মিনিট পরে আবার চেষ্টা করুন।'); return; }
    setReq({ id: attempt.current, at: Date.now() });
    if (r === 'credited') { setState('done'); onDone(); } else setState('waiting');
  }
  function again() { attempt.current = undefined; setReq(undefined); setTrx(''); setAmount(''); setState('form'); }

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
  const mine = numbers.filter((n) => n.method === method);
  return (
    <Card>
      <H2>টাকা যোগ করুন</H2>
      <P bold>১. মাধ্যম বেছে নিন</P>
      <View style={{ flexDirection: 'row', gap: 8 }}>{methods.map((m) => <Chip key={m} label={names[m]} active={method === m} onPress={() => setMethod(m)} />)}</View>
      <P bold>২. এই নাম্বারে Send Money করুন</P>
      {mine.map((n) => <Text key={n.number} selectable style={{ color: colors.text, fontSize: 22, fontWeight: '800' }}>{n.number}</Text>)}
      <Field label="কত টাকা পাঠিয়েছেন" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="১০০" />
      <P bold>৩. ট্রানজেকশন আইডি লিখুন</P>
      <Field label="ট্রানজেকশন আইডি (TrxID)" value={trx} onChangeText={(v) => setTrx(v.toUpperCase())} autoCapitalize="characters" maxLength={20} placeholder="9K2L8M3P" />
      <Banner tone="info" text="আইডি দেওয়ার পর সাধারণত ৫ মিনিটের মধ্যে টাকা যোগ হয়। যোগ হবে আপনার আসলে পাঠানো টাকা অনুযায়ী।" />
      <Button label="জমা দিন" onPress={() => void submit()} busy={busy} />
      {error ? <Banner text={error} /> : null}
    </Card>
  );
}
