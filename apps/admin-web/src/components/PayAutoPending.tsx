'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { RequirePermission } from './AdminShell';
import { dhakaTime, taka } from '@/src/lib/format';
import { getSupabase } from '@/src/lib/supabase';
import { Card, Notice } from '@/src/ui/primitives';
import { BackLink } from '../lib/nav';

type Row = { request_id: string; name: string; phone: string | null; paisa: number; method: string | null; trx: string | null; from_number: string | null; created: string; trx_at: string | null; reason: string; arrived: 'yes' | 'maybe' | 'no'; detail: string | null };
const M: Record<string, string> = { bkash: 'বিকাশ', nagad: 'নগদ', rocket: 'রকেট' };
// Plain reasons. "maybe_*" are possibilities only, never facts.
const WHY: Record<string, string> = {
  nothing: 'এই আইডির কোনো SMS বা নোটিফিকেশন আসেনি। অনুমোদনের আগে নগদ/বিকাশ/রকেট অ্যাপে এই আইডিটা খুঁজে দেখুন, টাকা সত্যিই এসেছে কি না। (নগদের SMS অনেক সময় আসেই না।)',
  late_notif: 'নোটিফিকেশন এসেছে কিন্তু ১০ মিনিটের সময়সীমার বাইরে, তাই নিজে যোগ হয়নি। নিচের সময় দেখে আর অ্যাপে আইডি মিলিয়ে হাতে অনুমোদন করতে পারেন।',
  no_id: 'ইউজার ট্রানজেকশন আইডি দেননি (পুরনো পেজ বা মাঝপথে ছেড়ে দিয়েছেন)।',
  phone_id: 'আইডির জায়গায় ফোন নম্বর লিখেছেন।',
  maybe_other: 'সম্ভবত ভুল মাধ্যম বা ভুল আইডি দিয়েছেন: একই অঙ্কের টাকা অন্য জায়গায় এসেছে। এটা অনুমান, নিশ্চিত না।',
  sms_held: 'SMS এসেছে, কিন্তু নিয়ম মেলায় আটকে আছে।',
  balance_mismatch: 'SMS এসেছে, কিন্তু ব্যালেন্স হিসাব মেলেনি।',
  time_mismatch: 'SMS এসেছে, কিন্তু সময় মেলেনি।',
  amount_mismatch: 'SMS এসেছে, কিন্তু অঙ্ক ইউজারের লেখা অঙ্কের সাথে মেলেনি।',
  before_phone: 'SMS ফোন চালুর আগের সময়ের, তাই নিজে যোগ করা হয়নি।',
  possible_added: 'একই অঙ্ক হয়তো আগেই হাতে যোগ করা হয়েছে।',
  sender_differs: 'SMS-এর প্রেরক নম্বর ইউজারের দেওয়া নম্বরের সাথে মেলেনি (রকেটে শুধু শেষ ৩ ডিজিট মেলানো হয়)। অন্যের আইডি হতে পারে, বা দোকান থেকে পাঠানো। অনুমোদনের আগে অ্যাপে দেখুন।',
  no_number: 'ইউজার প্রেরকের নম্বর দেননি (পুরনো অ্যাপ)। SMS এসেছে, কিন্তু নম্বর ছাড়া অটো যোগ হয় না।',
  sms_no_number: 'SMS-এ প্রেরকের নম্বর নেই বা পড়া যায়নি (যেমন দোকান থেকে পাঠানো), তাই অটো যোগ হয়নি। অ্যাপে মিলিয়ে অনুমোদন করুন।',
  notif_other: 'এই টাকা নোটিফিকেশনে আরেক রিকোয়েস্টে যোগ হয়ে গেছে।',
  over_limit: 'অনুমোদনের সীমার বেশি, আপনার অনুমোদন লাগবে।',
  over_notif_limit: 'নোটিফিকেশনে যোগের সীমার বেশি, SMS আসা পর্যন্ত অপেক্ষা।',
  two_same: 'একই অঙ্কের দুটো রিকোয়েস্ট, আইডি মেলানো SMS আসা পর্যন্ত অপেক্ষা।',
  notif_waiting: 'নোটিফিকেশন এসেছে, SMS (আইডি) আসার অপেক্ষা।',
  sibling: 'একই ইউজারের একই অঙ্কের আরেক রিকোয়েস্টে টাকা যোগ হয়ে গেছে। এটা দ্বিতীয়বার যোগ করবেন না, আগে যাচাই করুন।',
  auto_off: 'অটো বন্ধ আছে, হাতে অনুমোদন লাগবে।',
};
const ARR = { yes: { t: 'টাকা এসেছে', c: 'bg-green-500/15 text-green-500' }, maybe: { t: 'অন্য জায়গায় এসেছে (সম্ভাবনা)', c: 'bg-amber-500/15 text-amber-500' }, no: { t: 'টাকা আসার খবর নেই', c: 'bg-red-500/15 text-red-500' } } as const;

export function PayAutoPending() {
  return <RequirePermission permission="payouts.read"><Page /></RequirePermission>;
}

function ago(iso: string) {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  return m < 60 ? `${m} মিনিট` : m < 1440 ? `${Math.floor(m / 60)} ঘণ্টা` : `${Math.floor(m / 1440)} দিন`;
}

function Page() {
  const [rows, setRows] = useState<Row[]>();
  const [error, setError] = useState('');
  useEffect(() => {
    void (async () => {
      const r = await getSupabase().rpc('admin_pay_auto_pending');
      if (r.error) { setError('তালিকা আনা যায়নি।'); setRows([]); } else setRows((r.data ?? []) as Row[]);
    })();
  }, []);
  return <div className="mx-auto grid max-w-xl gap-3">
    <div className="flex items-center gap-2">
      <BackLink fallback="/pay-auto" aria-label="ফিরে যান" className="grid size-9 place-items-center rounded-xl bg-surface-2 text-primary-ink">‹</BackLink>
      <h1 className="text-xl font-bold">অপেক্ষমাণ পেমেন্ট</h1>
    </div>
    <Notice>শুধু অনুমোদনের আগে দেখার জন্য। "টাকা এসেছে" মানে সার্ভারে মিলে যাওয়া SMS/নোটিফিকেশন আছে; "খবর নেই" মানে এখনো কিছু আসেনি। অনুমানগুলো নিশ্চিত তথ্য নয়।</Notice>
    {error && <Notice tone="warn">{error}</Notice>}
    {rows && !rows.length && !error && <p className="text-sm text-ink-soft">কোনো অপেক্ষমাণ ডিপোজিট নেই।</p>}
    {rows?.map(r => <Card key={r.request_id} className="grid gap-1">
      <div className="flex items-center justify-between gap-2"><b className="text-lg">{taka(r.paisa)}</b><span className={`rounded-full px-2 py-0.5 text-xs font-bold ${ARR[r.arrived].c}`}>{ARR[r.arrived].t}</span></div>
      <div className="text-sm"><b>{r.name || 'ইউজার'}</b>{r.phone ? ` · ${r.phone}` : ''}</div>
      <div className="text-sm text-ink-soft">{r.method ? (M[r.method] ?? r.method) : 'মাধ্যম নেই'}{r.trx ? <> · আইডি <span className="select-all">{r.trx}</span></> : ' · আইডি নেই'}{r.from_number ? ` · নম্বর ${r.from_number}` : ''}</div>
      <div className="rounded-xl bg-surface-2 p-2 text-sm">{WHY[r.reason] ?? r.reason}{r.detail ? <div className="mt-1 text-xs text-ink-soft">{r.detail}</div> : null}</div>
      <div className="text-xs text-ink-soft">অপেক্ষা: {ago(r.created)} · অনুরোধ {dhakaTime(r.created)}</div>
    </Card>)}
  </div>;
}
