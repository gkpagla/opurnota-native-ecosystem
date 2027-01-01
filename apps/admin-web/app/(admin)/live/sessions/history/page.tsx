'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { RequirePermission } from '@/src/components/AdminShell';
import { dhakaTime, taka } from '@/src/lib/format';
import { getSupabase } from '@/src/lib/supabase';
import { Button, Card, EmptyState, Input, Notice, PageHeader, Select } from '@/src/ui/primitives';
import { BackLink } from '@/src/lib/nav';
import { useKeptState } from '@/src/lib/nav';

const statuses: Record<string, string> = { completed: 'সম্পন্ন', not_connected: 'সংযোগ হয়নি', listener_no_show: 'শ্রোতা যোগ দেননি', both_no_show: 'কেউ যোগ দেননি', cancelled: 'বাতিল' };
type Row = { id: string; source: string; media: string; guest_name: string | null; listener_name: string | null; started_at: string | null; ended_at: string; status: string; connected_seconds: number; billed_seconds: number | null; charge: number | null; earning: number | null; refund: number | null; end_cause: string | null };
const dateInDhaka = (date: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
const duration = (seconds: number) => Math.floor(seconds / 60) + ' মিনিট ' + seconds % 60 + ' সেকেন্ড';

export default function Page() {
  return <RequirePermission permission="users.read"><History /></RequirePermission>;
}

function History() {
  const [range, setRange] = useKeptState('range', 'today');
  const [date, setDate] = useKeptState('date', dateInDhaka(new Date()));
  const [search, setSearch] = useKeptState('search', '');
  const [media, setMedia] = useKeptState('media', '');
  const [source, setSource] = useKeptState('source', '');
  const [status, setStatus] = useKeptState('status', '');
  const [offset, setOffset] = useKeptState('offset', 0);
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let alive = true;
    let sequence = 0;
    const load = async () => {
      const ticket = ++sequence;
      const day = range === 'date' ? date : dateInDhaka(new Date());
      const midnight = Date.parse(day + 'T00:00:00+06:00');
      if (!Number.isFinite(midnight)) return;
      const args = { p_from: new Date(midnight - (range === 'week' ? 6 : 0) * 86400000).toISOString(),
        p_to: new Date(midnight + 86400000).toISOString(), p_search: search.trim(), p_media: media, p_source: source, p_status: status, p_offset: offset };
      const { data, error } = await getSupabase().rpc('admin_session_history', args);
      if (!alive || ticket !== sequence) return;
      setError(Boolean(error)); setRows((data ?? []) as Row[]); setLoading(false);
    };
    setLoading(true);
    const first = setTimeout(() => void load(), 200);
    const poll = setInterval(() => { if (!document.hidden && !offset) void load(); }, 10_000);
    return () => { alive = false; clearTimeout(first); clearInterval(poll); };
  }, [range, date, search, media, source, status, offset]);

  return <div className="grid gap-3">
    <BackLink fallback="/live/sessions" className="text-sm font-semibold text-primary-ink">← চলমান সেশনে ফিরুন</BackLink>
    <PageHeader title="সেশনের ইতিহাস" />
    <Input aria-label="অতিথি বা শ্রোতার নাম" placeholder="অতিথি বা শ্রোতার নাম" value={search} onChange={e => { setSearch(e.target.value); setOffset(0); }} />
    <div className="grid grid-cols-2 gap-2">
      <Select aria-label="সময়সীমা" value={range} onChange={e => { setRange(e.target.value); setOffset(0); }}><option value="today">আজ</option><option value="week">গত ৭ দিন</option><option value="date">তারিখ বাছুন</option></Select>
      <Select aria-label="মাধ্যম" value={media} onChange={e => { setMedia(e.target.value); setOffset(0); }}><option value="">অডিও ও ভিডিও</option><option value="audio">অডিও</option><option value="video">ভিডিও</option></Select>
      <Select aria-label="সেশনের ধরন" value={source} onChange={e => { setSource(e.target.value); setOffset(0); }}><option value="">সরাসরি ও বুকিং</option><option value="call">সরাসরি</option><option value="booking">বুকিং</option></Select>
      <Select aria-label="শেষের অবস্থা" value={status} onChange={e => { setStatus(e.target.value); setOffset(0); }}><option value="">সব অবস্থা</option>{Object.entries(statuses).map(([k,v]) => <option key={k} value={k}>{v}</option>)}</Select>
      {range === 'date' && <Input aria-label="তারিখ" type="date" value={date} onChange={e => { if (e.target.value) setDate(e.target.value); setOffset(0); }} />}
    </div>
    {loading ? <p role="status">লোড হচ্ছে…</p> : error ? <Notice tone="danger">সেশনের ইতিহাস লোড হয়নি।</Notice> : !rows.length ? <EmptyState>এই ফিল্টারে কোনো সেশন নেই।</EmptyState> :
      <Card className="divide-y divide-line">{rows.slice(0,25).map(row => <details key={row.source + row.id} className="py-3">
        <summary className="cursor-pointer">
          <span className="font-semibold">{row.guest_name || 'অতিথি'} → {row.listener_name || (row.source === 'call' && row.status === 'not_connected' ? 'কেউ গ্রহণ করেননি' : 'শ্রোতা')}</span>
          <span className="mt-1 block text-sm text-ink-soft">{row.media === 'video' ? 'ভিডিও' : 'অডিও'} · {row.source === 'booking' ? 'বুকিং' : 'সরাসরি'} · {statuses[row.status] || row.status} · {duration(row.connected_seconds)}</span>
          <time className="text-xs text-ink-soft">{dhakaTime(row.ended_at)}</time>
        </summary>
        <div className="mt-3 grid gap-1 text-sm">
          <p>শুরু: {row.started_at ? dhakaTime(row.started_at) : '—'}</p>
          <p>শেষ: {dhakaTime(row.ended_at)}</p>
          <p>চার্জ ধরা সময়: {row.billed_seconds === null ? '—' : duration(row.billed_seconds)}</p>
          <p>অতিথির চার্জ: {row.charge === null ? '—' : taka(row.charge)}</p>
          <p>শ্রোতার আয়: {row.earning === null ? '—' : taka(row.earning)}</p>
          {row.refund !== null && <p>ফেরত: {taka(row.refund)}</p>}
          {row.end_cause && <p>শেষের কারণ: {row.end_cause}</p>}
        </div>
      </details>)}</Card>}
    <div className="flex justify-between gap-2">
      <Button variant="secondary" disabled={loading || !offset} onClick={() => setOffset(n => Math.max(0,n-25))}>আগের পৃষ্ঠা</Button>
      <Button variant="secondary" disabled={loading || rows.length <= 25} onClick={() => setOffset(n => n+25)}>পরের পৃষ্ঠা</Button>
    </div>
  </div>;
}
