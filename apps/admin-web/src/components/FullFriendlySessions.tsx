'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { RequirePermission } from './AdminShell';
import { useAdminSession } from '@/src/lib/admin-session';
import { dhakaTime, taka } from '@/src/lib/format';
import { getSupabase } from '@/src/lib/supabase';
import { Button, Card, Input, Notice, PageHeader, Select } from '@/src/ui/primitives';

export type Session = { id: string; name: string; seconds: number; guest_paisa: number; listener_paisa: number; charge_mode: 'full' | 'per_minute'; active: boolean };
export type Listener = { id: string; nickname: string | null; selected: boolean; enabled: boolean; online: boolean };
export type History = { log: { at: string; action: 'on' | 'off'; nickname: string | null }[]; calls: { at: string; state: string; name: string | null; mode: string | null; seconds: number; guest_paisa: number; listener_paisa: number; connected_seconds: number | null; guest: string | null; listener: string | null; charged: number; refunded: number; earned: number }[] };
export type Overview = { sessions: Session[]; listeners: Listener[] };
const modeLabel = { full: 'Full payment (সংযোগ হলে পুরো টাকা)', per_minute: 'Per minute (ব্যবহৃত মিনিট অনুযায়ী)' } as const;

export function FullFriendlySessions() {
  return <RequirePermission permission="rates.read"><Page /></RequirePermission>;
}

function Page() {
  const { can } = useAdminSession();
  const manage = can('rates.manage');
  const [data, setData] = useState<Overview>();
  const [history, setHistory] = useState<History>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<string | null>(null); // session id, or 'new'
  const [form, setForm] = useState({ name: '', minutes: '30', guest: '', listener: '', mode: 'full', active: true, reason: '' });
  const [search, setSearch] = useState('');
  const [bulkReason, setBulkReason] = useState('');
  const [terms, setTerms] = useState({ listener: '', guest: '', reason: '' });
  const [termsMsg, setTermsMsg] = useState('');
  const [directN, setDirectN] = useState<number | null>(null);
  const termsLoaded = useRef(false); // fill the boxes once; the 15 s refresh must never overwrite what is being typed

  const load = useCallback(async () => {
    const { data, error } = await getSupabase().rpc('admin_fs_overview');
    if (error) setError('তথ্য লোড হয়নি।'); else { setError(''); setData(data as Overview); }
    const tr = await getSupabase().rpc('fs_terms');
    if (!tr.error && tr.data && !termsLoaded.current) { termsLoaded.current = true; const t = tr.data as { listener?: string | null; guest?: string | null }; setTerms(v => ({ ...v, listener: t.listener ?? '', guest: t.guest ?? '' })); }
    const dl = await getSupabase().rpc('admin_fs_direct_list');
    if (!dl.error && Array.isArray(dl.data)) setDirectN(dl.data.length);
    const h = await getSupabase().rpc('admin_fs_history');
    if (!h.error) setHistory(h.data as History);
  }, []);
  useEffect(() => { void load(); const t = setInterval(() => { if (!document.hidden) void load(); }, 15_000); return () => clearInterval(t); }, [load]);

  function edit(s: Session | null) {
    setEditing(s ? s.id : 'new');
    setForm(s ? { name: s.name, minutes: String(s.seconds / 60), guest: String(s.guest_paisa / 100), listener: String(s.listener_paisa / 100), mode: s.charge_mode, active: s.active, reason: '' }
      : { name: '', minutes: '30', guest: '', listener: '', mode: 'full', active: true, reason: '' });
  }
  async function save() {
    const minutes = Number(form.minutes), guest = Math.round(Number(form.guest) * 100), listener = Math.round(Number(form.listener) * 100);
    if (!form.name.trim() || !Number.isInteger(minutes) || minutes < 5 || minutes > 240 || !(guest > 0) || !(listener >= 0) || listener > guest) {
      setError('নাম, সময় (৫–২৪০ মিনিট), Guest-এর দাম ও শ্রোতার পাওনা ঠিক করে দিন। শ্রোতার পাওনা Guest-এর দামের বেশি হবে না।'); return;
    }
    if (form.reason.trim().length < 3) { setError('কারণ লিখুন।'); return; }
    setBusy(true); setError('');
    const { error } = await getSupabase().rpc('admin_fs_save_session', {
      p_id: editing === 'new' ? null : editing, p_name: form.name.trim(), p_seconds: minutes * 60, p_guest_paisa: guest,
      p_listener_paisa: listener, p_mode: form.mode, p_active: form.active, p_reason: form.reason.trim(),
    });
    setBusy(false);
    if (error) setError('সেভ হয়নি।'); else { setEditing(null); await load(); }
  }
  async function saveTerms() {
    if (terms.reason.trim().length < 3) { setTermsMsg('কারণ লিখুন (অন্তত ৩ অক্ষর)।'); return; }
    setBusy(true);
    const { error } = await getSupabase().rpc('admin_fs_save_terms', { p_listener: terms.listener, p_guest: terms.guest, p_reason: terms.reason.trim() });
    setBusy(false);
    setTermsMsg(error ? 'সেভ হয়নি। আবার চেষ্টা করুন।' : 'সেভ হয়েছে। এখন থেকে অ্যাপে এই লেখা দেখাবে।');
    if (!error) setTerms(v => ({ ...v, reason: '' }));
  }
  async function toggleListener(l: Listener) {
    const reason = window.prompt(l.selected ? 'বাদ দেওয়ার কারণ' : 'যোগ করার কারণ');
    if (!reason || reason.trim().length < 3) { setError('কারণ অন্তত ৩ অক্ষর লিখতে হবে।'); return; }
    setBusy(true);
    const { error } = await getSupabase().rpc('admin_fs_set_listener', { p_user: l.id, p_on: !l.selected, p_reason: reason.trim() });
    setBusy(false);
    if (error) setError('পরিবর্তন হয়নি।'); else await load();
  }

  async function setAll(on: boolean) {
    const reason = bulkReason.trim();
    if (reason.length < 3) { setError('আগে নিচের "কারণ" ঘরে অন্তত ৩ অক্ষর লিখুন, তারপর বাটন চাপুন।'); return; }
    if (!window.confirm(on ? 'সব শ্রোতাকে যোগ করবেন?' : 'সব শ্রোতাকে বাদ দেবেন?')) return;
    setBusy(true); setError('');
    const { error } = await getSupabase().rpc('admin_fs_set_all', { p_on: on, p_reason: reason });
    setBusy(false);
    if (error) setError('পরিবর্তন হয়নি।'); else await load();
  }
  const listeners = (data?.listeners ?? []).filter(l => !search.trim() || (l.nickname ?? '').toLowerCase().includes(search.trim().toLowerCase()));
  return <div className="grid gap-3">
    <PageHeader title="Full Friendly Session" />
    {error && <Notice tone="danger">{error}</Notice>}
    {(() => {
      const sel = (data?.listeners ?? []).filter(l => l.selected);
      const enabled = sel.filter(l => l.enabled);
      const live = enabled.filter(l => l.online);
      const directCount = directN ?? 0;
      const connected = (history?.calls ?? []).filter(c => c.state === 'connected').length;
      const items = [
        { href: '/full-friendly-session/connected', icon: '📹', title: 'লাইভ কানেক্ট সেশন', value: connected, note: 'এখন যেসব সেশনে কথা চলছে, সাথে কানেক্ট ইতিহাস', tone: 'from-rose-500/15' },
        { href: '/full-friendly-session/direct', icon: '📞', title: 'সরাসরি সেশন পারমিশন', value: directCount, note: 'যে Guest শ্রোতা বেছে সেশন শুরু করতে পারবেন', tone: 'from-violet-500/15' },
        { href: '/full-friendly-session/live', icon: '🟢', title: 'এখন লাইভ কে কে', value: live.length, note: 'চালু আছেন ও অনলাইনে', tone: 'from-emerald-500/15' },
        { href: '/full-friendly-session/enabled', icon: '✅', title: 'কে কে চালু করেছেন', value: enabled.length, note: `নির্বাচিত ${sel.length} জনের মধ্যে`, tone: 'from-sky-500/15' },
        { href: '/full-friendly-session/history', icon: '🕘', title: 'ইতিহাস', value: history?.calls.length ?? 0, note: 'সেশন ও চালু/বন্ধের তালিকা', tone: 'from-amber-500/15' },
      ];
      return <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{items.map(it => <Link key={it.href} href={it.href} className={`group rounded-3xl border border-line bg-gradient-to-br ${it.tone} to-surface p-5 shadow-card transition hover:-translate-y-0.5 hover:border-primary`}>
        <div className="flex items-center justify-between"><span className="text-2xl">{it.icon}</span><span className="text-sm text-ink-soft group-hover:text-primary">খুলুন →</span></div>
        <p className="mt-3 text-3xl font-bold tracking-tight text-ink">{it.value}</p>
        <p className="font-semibold text-ink">{it.title}</p>
        <p className="text-xs text-ink-soft">{it.note}</p>
      </Link>)}</div>;
    })()}
    <Card className="grid gap-3">
      <h2 className="font-bold">সেশন তালিকা</h2>
      <p className="text-sm text-ink-soft">Guest ভিডিও সেশনে এই সেশনগুলো দেখবে। টাকা কাটার নিয়ম যখন বদলাবেন, তখন থেকে নতুন সেশনে সেটাই চলবে। চলমান সেশন আগের নিয়মেই শেষ হবে।</p>
      {(data?.sessions ?? []).map(s => <div key={s.id} className="rounded-xl border border-line p-3">
        <p className="font-semibold">{s.name} {s.active ? '' : '(বন্ধ)'}</p>
        <p className="text-sm">{s.seconds / 60} মিনিট · Guest {taka(s.guest_paisa)} · শ্রোতা পাবেন {taka(s.listener_paisa)}</p>
        <p className="text-sm">{modeLabel[s.charge_mode]}</p>
        {manage && <Button variant="secondary" onClick={() => edit(s)}>সম্পাদনা</Button>}
      </div>)}
      {data && !data.sessions.length && <p className="text-sm">এখনো কোনো সেশন নেই।</p>}
      {manage && editing === null && <Button onClick={() => edit(null)}>+ নতুন সেশন</Button>}
      {editing !== null && <form className="grid gap-2" onSubmit={e => { e.preventDefault(); void save(); }}>
        <label className="grid gap-1">নাম<Input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></label>
        <label className="grid gap-1">সময় (মিনিট)<Input type="number" min={5} max={240} value={form.minutes} onChange={e => setForm({ ...form, minutes: e.target.value })} /></label>
        <label className="grid gap-1">Guest দেবে (৳)<Input type="number" min={1} step="0.01" value={form.guest} onChange={e => setForm({ ...form, guest: e.target.value })} /></label>
        <label className="grid gap-1">শ্রোতা পাবে (৳)<Input type="number" min={0} step="0.01" value={form.listener} onChange={e => setForm({ ...form, listener: e.target.value })} /></label>
        <label className="grid gap-1">টাকা কাটার নিয়ম
          <Select value={form.mode} onChange={e => setForm({ ...form, mode: e.target.value })}>
            <option value="full">{modeLabel.full}</option><option value="per_minute">{modeLabel.per_minute}</option>
          </Select></label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={form.active} onChange={e => setForm({ ...form, active: e.target.checked })} /> চালু</label>
        <label className="grid gap-1">কারণ<Input value={form.reason} onChange={e => setForm({ ...form, reason: e.target.value })} /></label>
        <div className="flex gap-2"><Button type="submit" disabled={busy}>সেভ</Button><Button type="button" variant="secondary" onClick={() => setEditing(null)}>বাতিল</Button></div>
      </form>}
    </Card>
    <Card className="grid gap-3">
      <h2 className="font-bold">কোন শ্রোতারা এই সেশন পাবেন</h2>
      <p className="text-sm text-ink-soft">একবার বাছলেই সব সেশনের কল পাবেন। পরে নতুন শ্রোতা এলে নিজে থেকে যোগ হবে না। শুধু এঁদের অ্যাপে কার্ড ও ring যাবে। নির্বাচিত: {(data?.listeners ?? []).filter(l => l.selected).length} জন, নিজে চালু করেছেন: {(data?.listeners ?? []).filter(l => l.selected && l.enabled).length} জন। শ্রোতা নিজে শর্ত মেনে চালু না করলে কল পাবেন না।</p>
      {manage && <label className="grid gap-1">কারণ (সবাইকে যোগ/বাদ দিতে লাগবে)<Input placeholder="যেমন: সবাইকে চালু করা হলো" value={bulkReason} onChange={e => setBulkReason(e.target.value)} /></label>}
      {manage && <div className="flex gap-2"><Button disabled={busy} onClick={() => void setAll(true)}>সবাইকে যোগ করুন</Button><Button variant="secondary" disabled={busy} onClick={() => void setAll(false)}>সবাইকে বাদ দিন</Button></div>}
      <Input placeholder="নাম দিয়ে খুঁজুন" value={search} onChange={e => setSearch(e.target.value)} />
      <div className="divide-y divide-line">{listeners.slice(0, 100).map(l => <div key={l.id} className="flex items-center justify-between gap-2 py-2">
        <span>{l.nickname || 'শ্রোতা'} {l.selected ? (l.enabled ? '· চালু' : '· বন্ধ') : ''} {l.selected && l.online ? '● অনলাইন' : ''}</span>
        {manage && <Button variant={l.selected ? 'primary' : 'secondary'} disabled={busy} onClick={() => void toggleListener(l)}>{l.selected ? 'নির্বাচিত ✓' : 'যোগ করুন'}</Button>}
      </div>)}</div>
    </Card>
    <Card className="grid gap-3">
      <h2 className="font-bold">শর্তাবলী / নিয়ম</h2>
      <p className="text-sm text-ink-soft">শ্রোতা চালু করার সময় এবং Guest সেশন শুরুর সময় এই লেখা দেখাবে। ফাঁকা রাখলে অ্যাপের আগের লেখাই চলবে।</p>
      <label className="grid gap-1">শ্রোতার চুক্তির লেখা<textarea className="min-h-32 rounded-xl border border-line bg-transparent p-2" maxLength={1200} value={terms.listener} onChange={e => setTerms(v => ({ ...v, listener: e.target.value }))} disabled={!manage} /></label>
      <label className="grid gap-1">Guest এর নিয়ম (দাম ও টাকা কাটার লাইনের নিচে দেখাবে)<textarea className="min-h-24 rounded-xl border border-line bg-transparent p-2" maxLength={1200} value={terms.guest} onChange={e => setTerms(v => ({ ...v, guest: e.target.value }))} disabled={!manage} /></label>
      {manage && <><label className="grid gap-1">কারণ<Input placeholder="যেমন: নিয়ম বদলানো হলো" value={terms.reason} onChange={e => setTerms(v => ({ ...v, reason: e.target.value }))} /></label>
      <Button disabled={busy} onClick={() => void saveTerms()}>সেভ করুন</Button></>}
      {termsMsg && <Notice tone={termsMsg.startsWith('সেভ হয়েছে') ? 'ok' : 'danger'}>{termsMsg}</Notice>}
    </Card>
  </div>;
}
