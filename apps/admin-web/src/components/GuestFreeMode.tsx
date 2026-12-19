'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { RequirePermission } from './AdminShell';
import { useAdminSession } from '@/src/lib/admin-session';
import { dhakaTime, taka } from '@/src/lib/format';
import { getSupabase } from '@/src/lib/supabase';
import { Button, Card, Input, Notice, PageHeader, Select } from '@/src/ui/primitives';

type Offer = { id: string; mode: string; starts_at: string; ends_at: string; stopped_at: string | null };
type Call = { id: string; media: string; closed_at: string; media_at: string | null; guest_name: string | null; listener_name: string | null; free_offer_seconds: number | null; earning: number };
type Report = { active: Offer | null; scheduled: Offer | null; offers: Offer[]; selected: string | null; rows: Call[]; guests: number; connected: number; seconds: number; cost: number };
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
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const { data, error } = await getSupabase().rpc('admin_guest_free_mode', { p_offer: offer || null, p_offset: offset });
    if (error) setError('ফ্রি মোডের তথ্য লোড হয়নি।');
    else setReport(data as Report);
  }, [offer, offset]);
  useEffect(() => {
    void load();
    const timer = setInterval(() => { if (!document.hidden) void load(); }, 10_000);
    return () => clearInterval(timer);
  }, [load]);
  const current = report?.active ?? report?.scheduled;
  const past = (report?.offers ?? []).filter(item => item.stopped_at || Date.parse(item.ends_at) <= Date.now());
  const selected = past.find(item => item.id === offer) ?? past[0];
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
    setBusy(true); setError('');
    try {
      const { error } = await getSupabase().rpc('admin_schedule_guest_free_mode', {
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
    <Link href={history ? '/guest-free-mode' : '/guest-free-mode/history'} className="font-semibold text-primary-ink">
      {history ? '← ফ্রি মোডে ফিরুন' : 'History · ফ্রি সেশনের ইতিহাস →'}
    </Link>
    {error && <Notice tone="danger">{error}</Notice>}
    {!history && <>
    <Card className="grid gap-3">
      <h2 className="font-bold">সময়সূচি সেট করুন</h2>
      {can('rates.manage') && <form className="grid gap-2" onSubmit={e => { e.preventDefault(); void save(true); }}>
        <Select aria-label="কলের ধরন" value={mode} onChange={e => setMode(e.target.value)}>
          {Object.entries(labels).map(([value,label]) => <option key={value} value={value}>{label}</option>)}
        </Select>
        <label className="grid gap-1">শুরুর তারিখ ও সময় (ঢাকা)<Input required type="datetime-local" value={start} onChange={e => setStart(e.target.value)} /></label>
        <label className="grid gap-1">শেষের তারিখ ও সময় (ঢাকা)<Input required type="datetime-local" value={end} onChange={e => setEnd(e.target.value)} /></label>
        <div className="flex gap-2">
          <Button type="submit" disabled={busy}>{report?.active || report?.scheduled ? 'নতুন সময়সূচি সেট করুন' : 'সময়সূচি সেট করুন'}</Button>
        </div>
      </form>}
    </Card>
    {current ? <Card className="grid gap-2">
      <p className={report?.active ? 'font-bold text-green-500' : 'font-bold text-amber-500'}>{report?.active ? '● চালু আছে' : '◷ নির্ধারিত'}</p>
      <p>{labels[current.mode]}</p>
      <p>শুরু: {dhakaTime(current.starts_at)}</p>
      <p>শেষ: {dhakaTime(current.ends_at)}</p>
      {can('rates.manage') && <Button type="button" variant="secondary" disabled={busy} onClick={() => void save(false)}>■ {report?.active ? 'বন্ধ করুন' : 'সময়সূচি বাতিল করুন'}</Button>}
    </Card> : report && <p className="text-sm text-ink-soft">কোনো অফার চালু বা নির্ধারিত নেই।</p>}
    </>}
    {history && <Card className="grid gap-3">
      {report && !past.length && <p>বন্ধ বা মেয়াদ শেষ হওয়া কোনো অফার নেই।</p>}
      {selected && <>
        <Select aria-label="শেষ হওয়া অফার" value={selected.id} onChange={e => { setOffer(e.target.value); setOffset(0); }}>
          {past.map(o => <option key={o.id} value={o.id}>{dhakaTime(o.starts_at)} · {labels[o.mode]} · {o.stopped_at ? 'বন্ধ করা হয়েছে' : 'মেয়াদ শেষ'}</option>)}
        </Select>
        <p className="text-sm">{selected.stopped_at ? 'বন্ধ করা হয়েছে' : 'মেয়াদ শেষ'}: {dhakaTime(selected.stopped_at ?? selected.ends_at)}</p>
        {report?.selected === selected.id && <>
        <p className="text-sm">গেস্ট {report.guests} · সংযুক্ত কল {report.connected} · {duration(report.seconds)} · খরচ {taka(report.cost)}</p>
        <div className="divide-y divide-line">
          {report.rows.slice(0,25).map(row => <div key={row.id} className="py-2">
            <p className="font-semibold">{row.guest_name || 'গেস্ট'} → {row.listener_name || 'শ্রোতা নেই'}</p>
            <p className="text-sm">{labels[row.media]} · {row.media_at ? duration(row.free_offer_seconds ?? 0) : 'সংযোগ হয়নি'} · {dhakaTime(row.closed_at)} · আয় {taka(row.earning)}</p>
          </div>)}
          {!report.rows.length && <p>এই অফারে এখনো কোনো কল শেষ হয়নি।</p>}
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
