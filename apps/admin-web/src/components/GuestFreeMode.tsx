'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { RequirePermission } from './AdminShell';
import { useAdminSession } from '@/src/lib/admin-session';
import { dhakaTime, taka } from '@/src/lib/format';
import { getSupabase } from '@/src/lib/supabase';
import { Button, Card, Input, Notice, PageHeader, Select } from '@/src/ui/primitives';
import { BackLink } from '../lib/nav';
import { useKeptState } from '../lib/nav';

type Offer = { id: string; mode: string; starts_at: string; ends_at: string; stopped_at: string | null; created_at?: string; daily_minutes_limit?: number | null };
type Call = { id: string; media: string; closed_at: string; media_at: string | null; guest_name: string | null; listener_name: string | null; free_offer_seconds: number | null; earning: number };
type Running = { id: string; media: string; media_at: string; guest_name: string | null; listener_name: string | null; elapsed_seconds: number };
type Report = { running: Running[]; running_count: number; active: Offer | null; scheduled: Offer | null; offers: Offer[]; selected: string | null; rows: Call[]; guests: number; connected: number; seconds: number; cost: number };
const labels: Record<string, string> = { audio: 'অডিও', video: 'ভিডিও', both: 'অডিও ও ভিডিও' };
const duration = (s: number) => Math.floor(s / 60) + ' মিনিট ' + s % 60 + ' সেকেন্ড';

export function GuestFreeMode({ history = false }: { history?: boolean }) {
  return <RequirePermission permission="finance.read"><FreeMode history={history} /></RequirePermission>;
}

function FreeMode({ history }: { history: boolean }) {
  const { can } = useAdminSession();
  const [report, setReport] = useState<Report>();
  const [offer, setOffer] = useState('');
  const [mode, setMode] = useState('audio');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [dailyLimit, setDailyLimit] = useState('');
  const [offset, setOffset] = useKeptState('offset', 0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const request = useRef(0);

  const load = useCallback(async () => {
    const currentRequest = ++request.current;
    const { data, error } = await getSupabase().rpc('admin_guest_free_mode', { p_offer: offer || null, p_offset: offset });
    if (currentRequest !== request.current) return;
    if (error) setError('ফ্রি মোডের তথ্য লোড হয়নি।');
    else { setError(''); setReport(data as Report); }
  }, [offer, offset]);
  useEffect(() => {
    void load();
    const timer = setInterval(() => { if (!document.hidden) void load(); }, 10_000);
    return () => clearInterval(timer);
  }, [load]);
  const current = report?.active ?? report?.scheduled;
  const offers = report?.offers ?? [];
  const selected = offers.find(item => item.id === offer) ?? report?.active ?? report?.scheduled ?? offers[0];
  const offerStatus = (item: Offer) => item.stopped_at ? 'বন্ধ করা হয়েছে' : Date.parse(item.ends_at) <= Date.now() ? 'বন্ধ · মেয়াদ শেষ' : Date.parse(item.starts_at) > Date.now() ? 'শুরু হবে' : '● চালু আছে';
  useEffect(() => {
    if (history && selected && offer !== selected.id) {
      setOffer(selected.id);
      setOffset(0);
    }
  }, [history, offer, selected]);

  async function save(enabled: boolean) {
    if (busy) return;
    const startsAt = Date.parse(start + ':00+06:00');
    const cutoff = Date.parse(end + ':00+06:00');
    if (enabled && (!Number.isFinite(startsAt) || !Number.isFinite(cutoff) || cutoff <= Math.max(startsAt, Date.now()))) {
      setError('শেষের সময় শুরুর সময়ের পরে এবং ভবিষ্যতে হতে হবে।');
      return;
    }
    const minutes = dailyLimit === '' ? null : Number(dailyLimit);
    if (enabled && minutes !== null && (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440)) {
      setError('দৈনিক সীমা ১ থেকে ১৪৪০ মিনিটের মধ্যে দিন।');
      return;
    }
    setBusy(true); setError('');
    try {
      const { error } = await getSupabase().rpc('admin_schedule_guest_free_mode', {
        p_daily_minutes_limit: enabled ? minutes : null,
        p_mode: enabled ? mode : null, p_starts_at: enabled ? new Date(startsAt).toISOString() : null, p_ends_at: enabled ? new Date(cutoff).toISOString() : null,
      });
      if (error) throw error;
      if (enabled) { setOffer(''); setOffset(0); }
      await load();
    } catch {
      setError('ফ্রি মোড পরিবর্তন করা যায়নি।');
    } finally { setBusy(false); }
  }
  return <div className="grid gap-3">
    <PageHeader title={history ? 'ফ্রি সেশনের ইতিহাস' : 'Guest ফ্রি মোড'} />
    {history
      ? <BackLink fallback="/guest-free-mode" className="font-semibold text-primary-ink">← ফ্রি মোডে ফিরুন</BackLink>
      : <Link href="/guest-free-mode/history" className="font-semibold text-primary-ink">History · ফ্রি সেশনের ইতিহাস →</Link>}
    {error && <Notice tone="danger">{error}</Notice>}
    {!history && <>
    <Card className="grid gap-3">
      <h2 className="font-bold">সময়সূচি সেট করুন</h2>
      {can('rates.manage') && <form className="grid gap-2" onSubmit={e => { e.preventDefault(); void save(true); }}>
        <Select aria-label="সেশনের ধরন" value={mode} onChange={e => setMode(e.target.value)}>
          {Object.entries(labels).map(([value,label]) => <option key={value} value={value}>{label}</option>)}
        </Select>
        <label className="grid gap-1">শুরুর তারিখ ও সময় (ঢাকা)<Input required type="datetime-local" value={start} onChange={e => setStart(e.target.value)} /></label>
        <label className="grid gap-1">শেষের তারিখ ও সময় (ঢাকা)<Input required type="datetime-local" value={end} onChange={e => setEnd(e.target.value)} /></label>
        <label className="grid gap-1">প্রতি গেস্টের দৈনিক ফ্রি সেশন সীমা (মিনিট)
          <Input type="number" min={1} max={1440} step={1} placeholder="খালি রাখলে সীমাহীন" value={dailyLimit} onChange={e => setDailyLimit(e.target.value)} />
        </label>
        <div className="flex gap-2">
          <Button type="submit" disabled={busy}>{report?.active || report?.scheduled ? 'নতুন সময়সূচি সেট করুন' : 'সময়সূচি সেট করুন'}</Button>
        </div>
      </form>}
    </Card>
    {current ? <Card className="grid gap-2">
      <p className={report?.active ? 'font-bold text-green-500' : 'font-bold text-amber-500'}>{report?.active ? '● চালু আছে' : '◷ নির্ধারিত'}</p>
      <p>{labels[current.mode]}</p>
      <p>দৈনিক সীমা · {current.daily_minutes_limit == null ? 'সীমাহীন' : `${current.daily_minutes_limit} মিনিট`}</p>
      <p>শুরু: {dhakaTime(current.starts_at)}</p>
      <p>শেষ: {dhakaTime(current.ends_at)}</p>
      {can('rates.manage') && <Button type="button" variant="secondary" disabled={busy} onClick={() => void save(false)}>■ {report?.active ? 'বন্ধ করুন' : 'সময়সূচি বাতিল করুন'}</Button>}
    </Card> : report && <p className="text-sm text-ink-soft">কোনো অফার চালু বা নির্ধারিত নেই।</p>}
    </>}
    {history && <Card className="grid gap-3">
      <h2 className="font-bold">অফার চালু ও বন্ধ করার রেকর্ড</h2>
      {report && !offers.length && <p>এখনো কোনো অফার তৈরি হয়নি।</p>}
      <div className="grid gap-2">{offers.map(item => <Button key={item.id} variant={selected?.id === item.id ? 'primary' : 'secondary'} onClick={() => { setOffer(item.id); setOffset(0); }}>{labels[item.mode]} · {dhakaTime(item.created_at ?? item.starts_at)} · {offerStatus(item)}</Button>)}</div>
      {selected && <>
        <p className="font-bold">{offerStatus(selected)}</p>
        {selected.created_at && <p className="text-sm">সেট করা হয়েছে · {dhakaTime(selected.created_at)}</p>}
        <p className="text-sm">শুরু · {dhakaTime(selected.starts_at)}</p>
        <p className="text-sm">দৈনিক সীমা · {selected.daily_minutes_limit == null ? 'সীমাহীন' : `${selected.daily_minutes_limit} মিনিট`}</p>
        <p className="text-sm">নির্ধারিত শেষ · {dhakaTime(selected.ends_at)}</p>
        {selected.stopped_at && <p className="text-sm">বন্ধ করা হয়েছে · {dhakaTime(selected.stopped_at)}</p>}
        {report?.selected === selected.id && <>
        <p className="text-sm">গেস্ট {report.guests} · চলমান {report.running_count ?? 0} · সম্পন্ন সংযুক্ত কল {report.connected}</p>
        <p className="text-sm">সম্পন্ন ফ্রি সময় {duration(report.seconds)} · শ্রোতার আয় {taka(report.cost)}</p>
        <h3 className="font-bold">চলমান সেশন</h3>
        {(report.running ?? []).map(row => <div key={row.id} className="rounded-xl border border-line p-3">
          <p className="font-semibold">{row.guest_name || 'গেস্ট'} → {row.listener_name || 'শ্রোতা'}</p>
          <p className="text-sm">{labels[row.media]} · শুরু {dhakaTime(row.media_at)} · প্রায় {duration(Number(row.elapsed_seconds))}</p>
          <p className="text-sm">চলমান · সময় ও আয় শেষ হলে চূড়ান্ত হবে</p>
        </div>)}
        {!report.running?.length && <p className="text-sm">এখন কোনো সেশন চলমান নেই।</p>}
        <h3 className="font-bold">সম্পন্ন সেশনের রেকর্ড</h3>
        <div className="divide-y divide-line">
          {report.rows.slice(0,25).map(row => <div key={row.id} className="py-2">
            <p className="font-semibold">{row.guest_name || 'গেস্ট'} → {row.listener_name || 'শ্রোতা নেই'}</p>
            <p className="text-sm">{labels[row.media]} · {row.media_at ? duration(row.free_offer_seconds ?? 0) : 'সংযোগ হয়নি'} · {dhakaTime(row.closed_at)} · আয় {taka(row.earning)}</p>
          </div>)}
          {!report.rows.length && <p>এই অফারে এখনো কোনো সেশন শেষ হয়নি। চলমান সেশন উপরে দেখুন।</p>}
        </div>
        <div className="flex justify-between gap-2">
          <Button disabled={!offset} variant="secondary" onClick={() => setOffset(n => Math.max(0,n-25))}>আগের পৃষ্ঠা</Button>
          <Button disabled={report.rows.length <=25} variant="secondary" onClick={() => setOffset(n => n+25)}>পরের পৃষ্ঠা</Button>
        </div>
        </>}
      </>}
    </Card>}
  </div>;
}
