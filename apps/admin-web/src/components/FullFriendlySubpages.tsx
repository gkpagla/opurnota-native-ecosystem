'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { RequirePermission } from './AdminShell';
import { dhakaTime, taka } from '@/src/lib/format';
import { getSupabase } from '@/src/lib/supabase';
import { useAdminSession } from '@/src/lib/admin-session';
import { Button, Card, Input, Notice, PageHeader } from '@/src/ui/primitives';
import type { History, Overview } from './FullFriendlySessions';
import { BackLink } from '../lib/nav';

// Sub-pages of Full Friendly Session. Data loads once on open and on the refresh button (no polling).
function Shell({ title, description, children, load, loading, error }: { title: string; description: string; children: ReactNode; load: () => void; loading: boolean; error: string }) {
  return <RequirePermission permission="rates.read"><div className="grid gap-3">
    <PageHeader title={title} description={description} actions={<>
      <BackLink fallback="/full-friendly-session" className="inline-flex min-h-10 items-center rounded-xl border border-line bg-surface px-4 text-sm text-ink hover:bg-surface-2">← Full Friendly Session</BackLink>
      <Button variant="secondary" disabled={loading} onClick={load}>{loading ? 'লোড হচ্ছে…' : 'রিফ্রেশ'}</Button>
    </>} />
    {error && <Notice tone="danger">{error}</Notice>}
    {children}
  </div></RequirePermission>;
}

function useFs(kind: 'overview' | 'history') {
  const [data, setData] = useState<Overview | History>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await getSupabase().rpc(kind === 'overview' ? 'admin_fs_overview' : 'admin_fs_history');
    setLoading(false);
    if (error) setError('তথ্য লোড হয়নি।'); else { setError(''); setData(data as Overview | History); }
  }, [kind]);
  useEffect(() => { void load(); }, [load]);
  return { data, error, loading, load: () => void load() };
}

function PersonRow({ name, online, note }: { name: string; online: boolean; note?: string }) {
  return <div className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-surface-2 px-4 py-3">
    <span className="font-semibold text-ink">{name}</span>
    <span className="flex items-center gap-2 text-sm text-ink-soft">{note}<span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs ${online ? 'bg-emerald-500/15 text-emerald-400' : 'bg-surface-3 text-ink-soft'}`}><span className={`h-2 w-2 rounded-full ${online ? 'bg-emerald-400' : 'bg-ink-soft/50'}`} />{online ? 'অনলাইন' : 'অফলাইন'}</span></span>
  </div>;
}

export function FullFriendlyLive() {
  const { data, error, loading, load } = useFs('overview');
  const list = ((data as Overview | undefined)?.listeners ?? []).filter(l => l.selected && l.enabled && l.online);
  return <Shell title="এখন লাইভ কে কে" description="যাঁরা নির্বাচিত, নিজে চালু করেছেন এবং এই মুহূর্তে অনলাইনে আছেন।" load={load} loading={loading} error={error}>
    <Card className="grid gap-2">
      <h2 className="font-bold">মোট {list.length} জন লাইভ</h2>
      {list.map(l => <PersonRow key={l.id} name={l.nickname || 'শ্রোতা'} online />)}
      {!loading && !list.length && <p className="text-sm text-ink-soft">এই মুহূর্তে কেউ লাইভ নেই। Guest এখন "এখন কেউ নেই" দেখবে।</p>}
    </Card>
  </Shell>;
}

export function FullFriendlyEnabled() {
  const { data, error, loading, load } = useFs('overview');
  const list = ((data as Overview | undefined)?.listeners ?? []).filter(l => l.selected && l.enabled);
  const waiting = ((data as Overview | undefined)?.listeners ?? []).filter(l => l.selected && !l.enabled);
  return <Shell title="কে কে চালু করেছেন" description="যাঁরা শর্ত মেনে Full Friendly Session চালু করেছেন।" load={load} loading={loading} error={error}>
    <Card className="grid gap-2">
      <h2 className="font-bold">চালু করেছেন {list.length} জন</h2>
      {list.map(l => <PersonRow key={l.id} name={l.nickname || 'শ্রোতা'} online={l.online} />)}
      {!loading && !list.length && <p className="text-sm text-ink-soft">এখনো কেউ চালু করেননি।</p>}
    </Card>
    <Card className="grid gap-2">
      <h2 className="font-bold">নির্বাচিত, কিন্তু এখনো চালু করেননি ({waiting.length} জন)</h2>
      {waiting.map(l => <PersonRow key={l.id} name={l.nickname || 'শ্রোতা'} online={l.online} note="বন্ধ" />)}
    </Card>
  </Shell>;
}

export function FullFriendlyHistory() {
  const { data, error, loading, load } = useFs('history');
  const h = data as History | undefined;
  return <Shell title="ইতিহাস" description="Full Friendly Session এর সেশন এবং শ্রোতার চালু/বন্ধের তালিকা।" load={load} loading={loading} error={error}>
    <Card className="grid gap-3">
      <h2 className="font-bold">সেশন কল ({h?.calls.length ?? 0})</h2>
      <div className="grid gap-2">{(h?.calls ?? []).map((c, i) => <div key={i} className="rounded-2xl border border-line bg-surface-2 p-3 text-sm">
        <p className="font-semibold text-ink">{c.guest || 'গেস্ট'} → {c.listener || 'শ্রোতা'} · {c.name}</p>
        <p className="text-ink-soft">{dhakaTime(c.at)} · {c.state === 'closed' ? 'শেষ' : 'চলমান'} · {Math.round((c.connected_seconds ?? 0) / 60)}/{c.seconds / 60} মিনিট</p>
        <p className="text-ink-soft">গেস্ট দিয়েছে {taka(c.charged)}{c.refunded ? ` (ফেরত ${taka(c.refunded)})` : ''} · শ্রোতা পেয়েছে {taka(c.earned)}</p>
      </div>)}{h && !h.calls.length && <p className="text-sm text-ink-soft">এখনো কোনো সেশন হয়নি।</p>}</div>
    </Card>
    <Card className="grid gap-3">
      <h2 className="font-bold">শ্রোতার চালু/বন্ধ ({h?.log.length ?? 0})</h2>
      <div className="grid gap-2">{(h?.log ?? []).map((l, i) => <p key={i} className="rounded-2xl border border-line bg-surface-2 px-4 py-2 text-sm text-ink">{dhakaTime(l.at)} · {l.nickname || 'শ্রোতা'} · {l.action === 'on' ? 'শর্ত মেনে চালু করেছেন' : 'বন্ধ করেছেন'}</p>)}
      {h && !h.log.length && <p className="text-sm text-ink-soft">এখনো কেউ চালু করেননি।</p>}</div>
    </Card>
  </Shell>;
}

function minutes(sec: number) { return `${Math.floor(sec / 60)} মি ${sec % 60} সে`; }

export function FullFriendlyConnected() {
  const { data, error, loading, load } = useFs('history');
  const calls = ((data as History | undefined)?.calls ?? []);
  const live = calls.filter(c => c.state === 'connected');
  const past = calls.filter(c => c.state !== 'connected' && c.state !== 'ringing' && (c.connected_seconds ?? 0) > 0);
  const now = Date.now();
  return <Shell title="লাইভ কানেক্ট সেশন" description="এই মুহূর্তে যেসব Full Friendly Session কানেক্ট আছে এবং আগের কানেক্ট ইতিহাস।" load={load} loading={loading} error={error}>
    <Card className="grid gap-3">
      <h2 className="font-bold">এখন কানেক্ট আছে ({live.length})</h2>
      <div className="grid gap-2 md:grid-cols-2">{live.map((c, i) => {
        const elapsed = Math.max(0, Math.round((now - new Date(c.at).getTime()) / 1000));
        const left = Math.max(0, c.seconds - elapsed);
        return <div key={i} className="rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-4 text-sm">
          <p className="flex items-center gap-2 font-bold text-ink"><span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />{c.name || 'সেশন'} · {c.seconds / 60} মিনিট</p>
          <p className="mt-1 text-ink">{c.guest || 'গেস্ট'} → {c.listener || 'শ্রোতা'}</p>
          <p className="text-ink-soft">শুরু {dhakaTime(c.at)} · চলছে {minutes(elapsed)} · বাকি প্রায় {minutes(left)}</p>
          <p className="text-ink-soft">গেস্ট {taka(c.guest_paisa)} · শ্রোতা পাবেন {taka(c.listener_paisa)} · {c.mode === 'full' ? 'Full payment' : 'Per minute'}</p>
        </div>;
      })}</div>
      {!loading && !live.length && <p className="text-sm text-ink-soft">এই মুহূর্তে কোনো সেশন কানেক্ট নেই।</p>}
    </Card>
    <Card className="grid gap-3">
      <h2 className="font-bold">History ({past.length})</h2>
      <p className="text-sm text-ink-soft">যেসব সেশন কানেক্ট হয়ে শেষ হয়েছে।</p>
      <div className="grid gap-2">{past.map((c, i) => <div key={i} className="rounded-2xl border border-line bg-surface-2 p-3 text-sm">
        <p className="font-semibold text-ink">{c.guest || 'গেস্ট'} → {c.listener || 'শ্রোতা'} · {c.name}</p>
        <p className="text-ink-soft">{dhakaTime(c.at)} · কানেক্ট ছিল {minutes(c.connected_seconds ?? 0)} / {c.seconds / 60} মিনিট</p>
        <p className="text-ink-soft">গেস্ট দিয়েছে {taka(c.charged)}{c.refunded ? ` (ফেরত ${taka(c.refunded)})` : ''} · শ্রোতা পেয়েছে {taka(c.earned)}</p>
      </div>)}{!loading && !past.length && <p className="text-sm text-ink-soft">এখনো কোনো কানেক্ট ইতিহাস নেই।</p>}</div>
    </Card>
  </Shell>;
}

type Guest = { id: string; nickname: string | null; phone: string | null; allowed?: boolean; added_at?: string };

export function FullFriendlyDirect() {
  const { can } = useAdminSession();
  const manage = can('rates.manage');
  const [list, setList] = useState<Guest[]>([]);
  const [found, setFound] = useState<Guest[]>([]);
  const [q, setQ] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await getSupabase().rpc('admin_fs_direct_list');
    setLoading(false);
    if (error) setError('তথ্য লোড হয়নি।'); else { setError(''); setList((data as Guest[]) ?? []); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  async function search() {
    const { data, error } = await getSupabase().rpc('admin_fs_search_guests', { p_q: q });
    if (error) setError('খোঁজা হয়নি।'); else { setError(''); setFound((data as Guest[]) ?? []); }
  }
  async function set(g: Guest, on: boolean) {
    if (reason.trim().length < 3) { setError('কারণ লিখুন (অন্তত ৩ অক্ষর)।'); return; }
    setBusy(true);
    const { error } = await getSupabase().rpc('admin_fs_set_direct', { p_user: g.id, p_on: on, p_reason: reason.trim() });
    setBusy(false);
    if (error) { setError('হয়নি। আবার চেষ্টা করুন।'); return; }
    setError('');
    await load();
    if (q.trim().length >= 2) await search();
  }
  const row = (g: Guest, on: boolean) => <div key={g.id} className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-surface-2 px-4 py-3">
    <span><span className="font-semibold text-ink">{g.nickname || 'Guest'}</span> <span className="text-sm text-ink-soft">{g.phone}</span></span>
    {manage && <Button variant={on ? 'secondary' : 'primary'} disabled={busy} onClick={() => void set(g, !on)}>{on ? 'বাদ দিন' : 'অনুমতি দিন'}</Button>}
  </div>;
  return <Shell title="সরাসরি সেশন পারমিশন" description="এই Guest রা Full Friendly কার্ডে চালু ও অনলাইন শ্রোতাদের তালিকা দেখে একজনকে বেছে শুধু তাঁর সাথেই সেশন শুরু করতে পারবেন। বাকি Guest আগের মতো random।" load={() => void load()} loading={loading} error={error}>
    <Card className="grid gap-3">
      <h2 className="font-bold">Guest খুঁজে অনুমতি দিন</h2>
      {manage && <label className="grid gap-1">কারণ (অনুমতি দিতে/বাদ দিতে লাগবে)<Input placeholder="যেমন: VIP Guest" value={reason} onChange={e => setReason(e.target.value)} /></label>}
      <div className="flex gap-2"><Input placeholder="নাম বা ফোন নম্বর" value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void search(); }} /><Button variant="secondary" onClick={() => void search()}>খুঁজুন</Button></div>
      <div className="grid gap-2">{found.map(g => row(g, g.allowed === true))}</div>
    </Card>
    <Card className="grid gap-2">
      <h2 className="font-bold">অনুমতি পাওয়া Guest ({list.length})</h2>
      {list.map(g => row(g, true))}
      {!loading && !list.length && <p className="text-sm text-ink-soft">এখনো কাউকে দেওয়া হয়নি।</p>}
    </Card>
  </Shell>;
}
