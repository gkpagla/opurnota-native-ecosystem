'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { RequirePermission } from './AdminShell';
import { useAdminSession } from '@/src/lib/admin-session';
import { dhakaTime, taka } from '@/src/lib/format';
import { getSupabase } from '@/src/lib/supabase';
import { Button, Card, Input, Notice, PageHeader, Select, Switch } from '@/src/ui/primitives';

type Num = { id: string; method: string; number: string; on: boolean };
type Held = { sms_id: number | null; method: string; trx: string; paisa: number; note: string | null; request_id: string | null; at: string };
type Data = {
  settings: { auto_enabled: boolean; approval_on: boolean; approval_limit_paisa: number };
  devices: { id: string; label: string; last_seen: string | null; active: boolean }[];
  today: { method: string; total: number; n: number }[];
  held: Held[]; orphans: Held[];
};
const M: Record<string, string> = { bkash: 'বিকাশ', nagad: 'নগদ', rocket: 'রকেট' };
const NOTE: Record<string, string> = { 'over limit': 'সীমার বেশি', 'time mismatch': 'সময় মেলেনি', 'balance mismatch': 'ব্যালেন্স মেলেনি', 'auto off': 'অটো বন্ধ ছিল', 'before phone start': 'ফোন চালুর আগের SMS', 'possible already added': 'হয়তো আগেই যোগ হয়েছে', 'sender number differs': 'প্রেরকের নম্বর মেলেনি', 'already credited via notification': 'নোটিফিকেশনে যোগ হয়ে গেছে', 'id differs from credited payment': 'যোগ হওয়া পেমেন্টের আইডি আলাদা', 'request already processed': 'রিকোয়েস্ট আগেই শেষ', 'credited via notification, SMS never confirmed': 'নোটিফিকেশনে যোগ হয়েছে, কিন্তু সেই আইডির SMS আজও আসেনি', 'sibling credited': 'একই অঙ্কের আরেক রিকোয়েস্টে যোগ হয়ে গেছে', 'user needs approval': 'এই ইউজারের পেমেন্ট হাতে অনুমোদন লাগবে' };
const REASON = 'Admin অটো পেমেন্ট পেজ';

export function PayAuto() {
  return <RequirePermission permission="payouts.read"><Page /></RequirePermission>;
}

function Page() {
  const { can } = useAdminSession();
  const edit = can('payouts.manage');
  const [d, setD] = useState<Data>();
  const [nums, setNums] = useState<Num[]>([]);
  const [limit, setLimit] = useState('');
  const [method, setMethod] = useState('bkash');
  const [number, setNumber] = useState('');
  const [label, setLabel] = useState('');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const s = getSupabase();
    const [a, b] = await Promise.all([s.rpc('admin_pay_auto_get'), s.rpc('admin_pay_auto_numbers')]);
    if (a.error || b.error) { setError('তথ্য লোড হয়নি।'); return; }
    setError(''); setD(a.data as Data); setNums(b.data as Num[]);
    setLimit(v => v || String(Math.round(((a.data as Data).settings.approval_limit_paisa ?? 500000) / 100)));
  }, []);
  useEffect(() => {
    void load();
    const t = setInterval(() => { if (!document.hidden) void load(); }, 30_000);
    return () => clearInterval(t);
  }, [load]);

  async function run(fn: () => PromiseLike<{ error: unknown }>, fail: string) {
    if (busy) return;
    setBusy(true); setError('');
    const { error: e } = await fn();
    setBusy(false);
    if (e) setError(fail); else await load();
  }
  const set = (key: string, value: unknown) => run(() => getSupabase().rpc('admin_pay_auto_set', { p_key: key, p_value: value, p_reason: REASON }), 'পরিবর্তন সংরক্ষণ হয়নি।');
  const numberSet = (id: string | null, on: boolean, remove = false) => run(() => getSupabase().rpc('admin_pay_auto_number_set', { p_id: id, p_method: method, p_number: number, p_on: on, p_remove: remove, p_reason: REASON }), 'নাম্বার সংরক্ষণ হয়নি।');
  const approve = (id: number) => run(() => getSupabase().rpc('admin_pay_auto_approve', { p_sms: id, p_reason: REASON }), 'অ্যাপ্রুভ করা যায়নি।');
  async function newDevice() {
    if (!label.trim() || busy) return;
    setBusy(true); setError('');
    const { data, error: e } = await getSupabase().rpc('admin_pay_auto_device_new', { p_label: label.trim() });
    setBusy(false);
    if (e) setError('ফোন যোগ হয়নি।'); else { setToken(String(data)); setLabel(''); await load(); }
  }
  const silent = (t: string | null) => !t || Date.now() - Date.parse(t) > 10 * 60_000;
  const s = d?.settings;
  return <div className="grid gap-3">
    <PageHeader title="অটো পেমেন্ট" description="বিকাশ, নগদ ও রকেটের SMS দেখে টাকা নিজে নিজে যোগ হয়।" />
    {error && <Notice tone="danger">{error}</Notice>}
    {s && <Card className="grid gap-3">
      <Switch label="অটো টাকা যোগ চালু" checked={!!s.auto_enabled} disabled={!edit || busy} onChange={v => void set('auto_enabled', v)} />
      <p className="text-sm text-ink-soft">বন্ধ থাকলে ইউজাররা আগের মতোই টাকা যোগের পেজ দেখবে এবং আপনি হাতে অ্যাপ্রুভ করবেন।</p>
      <Switch label="বেশি টাকায় আপনার অনুমোদন লাগবে" checked={!!s.approval_on} disabled={!edit || busy} onChange={v => void set('approval_on', v)} />
      <label className="grid gap-1 text-sm">সীমা (৳) — এর বেশি হলে অনুমোদন লাগবে
        <div className="flex gap-2"><Input inputMode="numeric" value={limit} onChange={e => setLimit(e.target.value.replace(/\D/g, ''))} disabled={!edit} />
          {edit && <Button type="button" disabled={busy || !limit} onClick={() => void set('approval_limit_paisa', Number(limit) * 100)}>সেভ</Button>}</div>
      </label>
    </Card>}
    <Card className="grid gap-2">
      <h2 className="font-bold">নাম্বার</h2>
      {!nums.length && <p className="text-sm text-ink-soft">এখনো কোনো নাম্বার নেই।</p>}
      {nums.map(n => <div key={n.id} className="flex items-center justify-between gap-2 border-b border-line py-2">
        <span>{M[n.method]} · {n.number}</span>
        <span className="flex items-center gap-2">
          <Switch label={n.on ? 'চালু' : 'বন্ধ'} checked={n.on} disabled={!edit || busy} onChange={v => void numberSet(n.id, v)} />
          {edit && <Button type="button" variant="secondary" disabled={busy} onClick={() => void numberSet(n.id, n.on, true)}>মুছুন</Button>}
        </span></div>)}
      {edit && <form className="grid gap-2" onSubmit={e => { e.preventDefault(); void numberSet(null, true); }}>
        <Select aria-label="মাধ্যম" value={method} onChange={e => setMethod(e.target.value)}>{Object.entries(M).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
        <Input required inputMode="tel" placeholder="নাম্বার" value={number} onChange={e => setNumber(e.target.value)} />
        <Button type="submit" disabled={busy}>নাম্বার যোগ করুন</Button>
      </form>}
      <p className="text-xs text-ink-soft">নাম্বার বন্ধ করলে ইউজাররা আর দেখবে না, কিন্তু আগে পাঠানো টাকার SMS তখনও মিলবে।</p>
    </Card>
    <Card className="grid gap-2">
      <h2 className="font-bold">SIM ফোন</h2>
      {d?.devices.map(v => <div key={v.id} className="flex justify-between border-b border-line py-2">
        <span>{v.label}</span>
        <span className={silent(v.last_seen) ? 'font-bold text-amber-500' : 'font-bold text-green-500'}>{silent(v.last_seen) ? '⚠ নীরব' : '● সক্রিয়'}{v.last_seen ? ' · ' + dhakaTime(v.last_seen) : ''}</span></div>)}
      {d?.devices.some(v => silent(v.last_seen)) && <Notice tone="warn">কোনো ফোন ১০ মিনিটের বেশি কোনো খবর পাঠায়নি।</Notice>}
      {edit && <form className="grid gap-2" onSubmit={e => { e.preventDefault(); void newDevice(); }}>
        <Input placeholder="ফোনের নাম (যেমন: ফোন ১)" value={label} onChange={e => setLabel(e.target.value)} />
        <Button type="submit" disabled={busy}>নতুন ফোন যোগ করুন</Button>
      </form>}
      {token && <Notice tone="warn" title="ফোনে এই কোডটি বসান (এটি আর দেখা যাবে না)"><code className="break-all select-all">{token}</code></Notice>}
    </Card>
    <Link href="/pay-auto/pending" className="flex items-center justify-between rounded-2xl border border-line bg-surface p-4"><b>অপেক্ষমাণ পেমেন্ট ও কারণ</b><span className="text-sm font-bold text-primary-ink">দেখুন ›</span></Link>
    <Card className="grid gap-2">
      <Link href="/pay-auto/today" className="flex items-center justify-between"><h2 className="font-bold">আজকের অটো যোগ</h2><span className="text-sm font-bold text-primary-ink">বিস্তারিত ›</span></Link>
      {!d?.today.length && <p className="text-sm text-ink-soft">আজ এখনো কিছু নেই।</p>}
      {d?.today.map(t => <div key={t.method} className="flex justify-between py-1"><span>{M[t.method]}</span><b>{taka(t.total)} ({t.n}টি)</b></div>)}
    </Card>
    {!!d?.held.length && <Card className="grid gap-2">
      <h2 className="font-bold">আপনার অনুমোদনের অপেক্ষায়</h2>
      {d.held.map((h, i) => <div key={`${h.sms_id ?? 'n'}-${i}`} className="flex items-center justify-between gap-2 border-b border-line py-2">
        <span>{M[h.method]} · {h.trx}<br /><small>{taka(h.paisa)} · {NOTE[h.note ?? ''] ?? h.note} · {dhakaTime(h.at)}</small></span>
        {edit && h.request_id && h.sms_id !== null && <Button type="button" disabled={busy} onClick={() => void approve(h.sms_id!)}>অ্যাপ্রুভ</Button>}</div>)}
    </Card>}
    {!!d?.orphans.length && <Card className="grid gap-2">
      <h2 className="font-bold">আইডি ছাড়া আসা টাকা</h2>
      {d.orphans.map(h => <div key={h.sms_id} className="flex justify-between border-b border-line py-2"><span>{M[h.method]} · {h.trx}</span><span>{taka(h.paisa)} · {dhakaTime(h.at)}</span></div>)}
    </Card>}
  </div>;
}
