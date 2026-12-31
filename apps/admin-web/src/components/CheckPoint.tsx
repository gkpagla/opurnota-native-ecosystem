'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { RequirePermission } from './AdminShell';
import { dhakaTime, taka } from '@/src/lib/format';
import { getSupabase, isMissingFunction } from '@/src/lib/supabase';
import { Badge, Button, Card, EmptyState, Notice, Stat, Switch } from '@/src/ui/primitives';
import { ReasonDialog } from '@/src/ui/ReasonDialog';

/** public.admin_checkpoint_* (live-sql/114_checkpoint.sql). Phones with more than one account. Nothing here acts by itself: every change is an admin tap. */
interface Web { ip: string | null; fp?: string | null; info: { model?: string; os?: string; browser?: string; city?: string; region?: string; country?: string; net?: string } | null }
interface Acct {
  id: string; nickname: string; phone: string | null; role: 'a' | 'b'; joined: string; platform: string; first_seen: string; last_seen: string; seen_count: number;
  balance: number; added: number; daily_seconds: number; daily_days: number; daily_cost: number; offer_seconds: number; offer_cost: number; free_off: boolean; blocked: boolean; closed: boolean;
  rejected_deposits: number; chat_violations: number; chat_suspensions: number; reports: number; blocks_received: number;
  ip: string | null; agent: string | null; web: Web | null;
}
interface Ev { kind: string; detail: string | null; user_id: string | null; by: string; at: string }
interface Phone {
  device_hash: string; accounts: number; has_guest: boolean; has_listener: boolean; first_seen: string; last_seen: string;
  days_double_free: number; today_double_free: number; suspend: { until: string | null; reason: string | null } | null; ok: boolean; ok_reason: string | null; users: Acct[]; events: Ev[];
}
interface Result { summary: { phones: number; accounts: number; double_free_today: number; ok_phones: number }; has_more: boolean; phones: Phone[] }
type Filter = 'all' | 'new' | 'mixed' | 'ok';
const FILTERS: Array<[Filter, string]> = [['all', 'সব'], ['new', 'নতুন'], ['mixed', 'গেস্ট + শ্রোতা'], ['ok', 'দেখা হয়েছে']];
const PAGE = 30;
const EV: Record<string, string> = { note: 'নোট', free_off: 'ফ্রি বন্ধ', free_on: 'ফ্রি চালু', block: 'ব্লক', unblock: 'আনব্লক', ok: '"ঠিক আছে" দেওয়া', unok: '"ঠিক আছে" তোলা', suspend: 'নতুন অ্যাকাউন্ট বন্ধ', unsuspend: 'নতুন অ্যাকাউন্ট আবার চালু' };
const REASONS = ['পরিবারের ফোন', 'আমাদের টেস্ট ফোন', 'একই ফোনে একাধিক ফ্রি নিয়েছে'] as const;

type Pending =
  | { t: 'free'; hash: string; users: Acct[]; off: boolean }
  | { t: 'block'; hash: string; user: Acct; blocked: boolean }
  | { t: 'ok'; hash: string; ok: boolean }
  | { t: 'suspend'; hash: string; on: boolean; until: string | null; label: string }
  | { t: 'note'; hash: string };

const mins = (s: number) => `${Math.floor(s / 60)} মি ${s % 60} সে`;
const area = (w: Web | null) => (w?.info ? [w.info.city, w.info.region, w.info.country].filter((x, n, a) => x && a.indexOf(x) === n).join(', ') + (w.info.net ? ` · ${w.info.net}` : '') : '');

export function CheckPoint() {
  return <RequirePermission permission="users.read"><CheckPointInner /></RequirePermission>;
}

export function CheckPointInner() {
  // Remembers filter, page, open card and scroll while an admin visits a profile, so Back lands on the same place.
  const saved = useRef<{ filter: Filter; offset: number; open: string | null; y: number } | null>(null);
  if (saved.current === null && typeof window !== 'undefined') {
    try { saved.current = JSON.parse(window.sessionStorage.getItem('checkpoint-state') ?? 'null'); } catch { /* ignore */ }
    saved.current ??= { filter: 'all', offset: 0, open: null, y: 0 };
  }
  const [filter, setFilter] = useState<Filter>(saved.current?.filter ?? 'all');
  const [offset, setOffset] = useState(saved.current?.offset ?? 0);
  const [tick, setTick] = useState(0);
  const [data, setData] = useState<Result | null>(null);
  const [problem, setProblem] = useState<'missing' | 'failed' | null>(null);
  const [open, setOpen] = useState<string | null>(saved.current?.open ?? null);
  const restored = useRef(false);
  useEffect(() => { if (data && !restored.current) { restored.current = true; const y = saved.current?.y ?? 0; if (y) setTimeout(() => window.scrollTo(0, y), 50); } }, [data]);
  const remember = () => window.sessionStorage.setItem('checkpoint-state', JSON.stringify({ filter, offset, open, y: window.scrollY }));
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const [period, setPeriod] = useState<Record<string, string>>({}); // per phone: '' = until I turn it off, '1' | '7' | '30' days, or a date YYYY-MM-DD
  const periodOf = (h: string) => period[h] ?? '';
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  useEffect(() => {
    let alive = true;
    setData(null);
    void getSupabase().rpc('admin_checkpoint_list', { p_filter: filter, p_offset: offset }).then(({ data: d, error: e }) => {
      if (!alive) return;
      setProblem(isMissingFunction(e) ? 'missing' : e ? 'failed' : null);
      setData(!e && d && typeof d === 'object' ? (d as Result) : null);
    });
    return () => { alive = false; };
  }, [filter, offset, tick]);

  const run = useCallback(async (reason: string) => {
    if (!pending) return;
    setBusy(true); setError('');
    const sb = getSupabase();
    const r = pending.t === 'free' ? await sb.rpc('admin_checkpoint_free', { p_hash: pending.hash, p_users: pending.users.map(u => u.id), p_off: pending.off, p_reason: reason })
      : pending.t === 'block' ? await sb.rpc('admin_checkpoint_block', { p_hash: pending.hash, p_user: pending.user.id, p_blocked: pending.blocked, p_reason: reason })
      : pending.t === 'suspend' ? await sb.rpc('admin_checkpoint_suspend', { p_hash: pending.hash, p_on: pending.on, p_until: pending.until, p_reason: reason })
      : pending.t === 'ok' ? await sb.rpc('admin_checkpoint_ok', { p_hash: pending.hash, p_ok: pending.ok, p_reason: reason })
      : await sb.rpc('admin_checkpoint_note', { p_hash: pending.hash, p_note: reason });
    setBusy(false);
    if (r.error) { setError(/Permission|permission/.test(r.error.message) ? 'এই কাজের অনুমতি আপনার নেই।' : 'কাজটি হয়নি। আবার চেষ্টা করুন।'); return; }
    setPending(null); setDone('হয়েছে। কাজটি অডিট লগে লেখা হয়েছে।'); setTick(t => t + 1);
  }, [pending]);

  const title = !pending ? '' : pending.t === 'free' ? (pending.off ? 'ফ্রি মিনিট বন্ধ করবেন?' : 'ফ্রি মিনিট চালু করবেন?')
    : pending.t === 'block' ? (pending.blocked ? 'অ্যাকাউন্ট ব্লক করবেন?' : 'অ্যাকাউন্ট আনব্লক করবেন?')
    : pending.t === 'suspend' ? (pending.on ? 'এই ফোন থেকে নতুন অ্যাকাউন্ট বন্ধ করবেন?' : 'এই ফোন থেকে নতুন অ্যাকাউন্ট আবার চালু করবেন?')
    : pending.t === 'ok' ? (pending.ok ? 'এই ফোন "ঠিক আছে" দেবেন?' : '"ঠিক আছে" তুলে নেবেন?') : 'নোট লিখুন';
  const summary = !pending ? null : pending.t === 'free' ? <>{pending.users.map(u => u.nickname).join(', ')}{pending.off ? ' — রোজকার ফ্রি মিনিট পাবে না (অ্যাডমিনের ফ্রি অফার বন্ধ হবে না)। টাকা দিয়ে সেশন করতে পারবে।' : ' — ফ্রি মিনিট আগামীকাল থেকে আবার পাবে।'}</>
    : pending.t === 'block' ? <>{pending.user.nickname}{pending.blocked ? ' — লগইন থাকলেও সেশন, চ্যাট, সবই আটকে যাবে।' : ' — আবার সব চালু হবে।'}</>
    : pending.t === 'suspend' ? <>{pending.on ? `এই ফোন থেকে কেউ নতুন অ্যাকাউন্ট খুলতে পারবে না (${pending.label})। আগের অ্যাকাউন্ট যেমন আছে তেমনই থাকবে।` : 'এই ফোন থেকে আবার নতুন অ্যাকাউন্ট খোলা যাবে।'}</>
    : pending.t === 'ok' ? <>{pending.ok ? 'এই ফোন আর সন্দেহের তালিকায় আসবে না। কিছু আটকাবে না।' : 'ফোনটি আবার সন্দেহের তালিকায় ফিরবে।'}</> : <>নোটটি এই ফোনের ইতিহাসে থাকবে।</>;

  return <div className="mx-auto grid max-w-xl gap-3">
    <div>
      <h1 className="text-xl font-bold">চেক পয়েন্ট</h1>
      <p className="text-xs text-ink-soft">যে ফোনে একাধিক অ্যাকাউন্ট আছে। এখানে কিছুই নিজে নিজে হয় না, শুধু আপনি চাপলে হয়।</p>
    </div>
    {problem === 'missing' && <Notice tone="warn" title="এখনও চালু হয়নি">চেক পয়েন্টের SQL এই ডাটাবেসে নেই।</Notice>}
    {problem === 'failed' && <Notice tone="danger">তালিকা লোড করা যায়নি।</Notice>}
    {done && <Notice tone="ok">{done}</Notice>}
    <div className="grid grid-cols-3 gap-2">
      <Stat label="একাধিক অ্যাকাউন্টের ফোন" value={data ? data.summary.phones : '—'} />
      <Stat label="মোট অ্যাকাউন্ট" value={data ? data.summary.accounts : '—'} />
      <Stat label="আজ দুবার ফ্রি" value={data ? data.summary.double_free_today : '—'} />
    </div>
    <div role="group" aria-label="ফিল্টার" className="flex flex-wrap gap-2">
      {FILTERS.map(([v, l]) => <button key={v} type="button" aria-pressed={filter === v} onClick={() => { setFilter(v); setOffset(0); setOpen(null); setDone(''); }}
        className={`rounded-xl border px-3 py-1.5 text-xs font-semibold ${filter === v ? 'border-primary bg-primary/10 text-primary-ink' : 'border-line text-ink-soft'}`}>{l}</button>)}
      <Button variant="ghost" onClick={() => setTick(t => t + 1)}>রিফ্রেশ</Button>
    </div>
    <p className="text-xs text-ink-soft">IP থেকে এলাকা শুধু আন্দাজ। একই IP-তে থাকা মানেই একই মানুষ নয়, পরিবার বা একই নেটওয়ার্কের মানুষও হতে পারে।</p>
    {data === null ? (problem ? null : <p role="status" className="text-sm text-ink-soft">লোড হচ্ছে…</p>)
      : data.phones.length === 0 ? <EmptyState>এখানে কোনো ফোন নেই।</EmptyState>
      : data.phones.map(p => {
        const isOpen = open === p.device_hash;
        const on = p.users.filter(u => !u.free_off);
        return <Card key={p.device_hash} className="grid gap-2 !p-4 text-sm">
          <div className="grid gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <b className="text-base text-ink">ফোন ছাপ {p.device_hash.slice(0, 8)}</b>
              {(() => { const m = p.users.find(u => u.web?.info?.model)?.web?.info?.model; return m ? <span className="text-xs text-ink-soft">{m}</span> : null; })()}
              <Badge>{p.accounts}টি অ্যাকাউন্ট</Badge>
              {p.today_double_free > 0 && <Badge tone="danger">আজ দুবার ফ্রি</Badge>}
              {p.has_guest && p.has_listener && <Badge tone="warn">গেস্ট + শ্রোতা</Badge>}
              {p.ok && <Badge tone="ok">ঠিক আছে</Badge>}
              {p.suspend && <Badge tone="danger">{p.suspend.until ? `নতুন অ্যাকাউন্ট বন্ধ · ${dhakaTime(p.suspend.until)} পর্যন্ত` : 'নতুন অ্যাকাউন্ট বন্ধ'}</Badge>}
            </div>
            <ul className="grid gap-1">
              {p.users.map(u => <li key={u.id}>
                <Link href={`/users/${u.id}?from=checkpoint`} onClick={remember} className="flex flex-wrap items-center gap-2 rounded-lg bg-surface-2 px-3 py-2 font-semibold text-primary-ink">
                  <span className="underline">{u.nickname || 'ইউজার'}</span>
                  <span className="text-xs font-normal text-ink-soft">{u.role === 'b' ? 'শ্রোতা' : 'গেস্ট'} · {u.phone ?? '—'}</span>
                  {u.blocked && <Badge tone="danger">ব্লক</Badge>}
                </Link>
              </li>)}
            </ul>
            {(() => {
              const sum = (f: (u: Acct) => number) => p.users.reduce((a, u) => a + f(u), 0);
              const items = [
                p.days_double_free ? `${p.days_double_free} দিন একাধিক জন রোজকার ফ্রি নিয়েছে` : '',
                sum(u => u.daily_seconds) ? `রোজকার ফ্রি মোট ${mins(sum(u => u.daily_seconds))}` : '',
                sum(u => u.offer_seconds) ? `অ্যাডমিনের ফ্রি অফার মোট ${mins(sum(u => u.offer_seconds))}` : '',
                sum(u => u.rejected_deposits) ? `ভুল/বাতিল ট্রানজেকশন ${sum(u => u.rejected_deposits)}` : '',
                sum(u => u.chat_violations) ? `চ্যাট নিয়ম ভাঙা ${sum(u => u.chat_violations)}` : '',
                sum(u => u.chat_suspensions) ? `চ্যাট বন্ধ ${sum(u => u.chat_suspensions)} বার` : '',
                sum(u => u.reports) ? `রিপোর্ট ${sum(u => u.reports)}` : '',
                sum(u => u.blocks_received) ? `ব্লক খেয়েছে ${sum(u => u.blocks_received)}` : '',
              ].filter(Boolean);
              return <p className="rounded-lg border border-line px-3 py-2 text-xs text-ink-soft">{items.length ? items.join(' · ') : 'কোনো অভিযোগ বা ফ্রি ব্যবহার নেই'}</p>;
            })()}
            <span className="text-xs text-ink-soft">শেষবার এসেছে {dhakaTime(p.last_seen)}</span>
            <Button variant="secondary" onClick={() => setOpen(isOpen ? null : p.device_hash)} aria-expanded={isOpen}>{isOpen ? 'বিস্তারিত বন্ধ করুন' : 'বিস্তারিত ও কাজ'}</Button>
          </div>
          {isOpen && <div className="grid gap-3">
            {p.users.map(u => <div key={u.id} className="grid gap-1 rounded-xl bg-surface-2 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <Link href={`/users/${u.id}?from=checkpoint`} onClick={remember} className="font-bold text-primary-ink underline">{u.nickname || 'ইউজার'}</Link>
                <Badge>{u.role === 'b' ? 'শ্রোতা' : 'গেস্ট'}</Badge>
                {u.blocked && <Badge tone="danger">ব্লক</Badge>}
                {u.closed && <Badge tone="danger">বন্ধ অ্যাকাউন্ট</Badge>}
              </div>
              <p className="text-xs text-ink-soft">{u.phone ?? '—'} · খুলেছে {dhakaTime(u.joined)}</p>
              <p className="text-xs text-ink-soft">ফোনে প্রথম {dhakaTime(u.first_seen)} · শেষ {dhakaTime(u.last_seen)} · {u.platform}</p>
              <p className="text-xs">ব্যালেন্স <b>{taka(u.balance)}</b> · মোট যোগ <b>{taka(u.added)}</b></p>
              <p className="text-xs">রোজকার ফ্রি মিনিট: <b>{mins(u.daily_seconds)}</b> ({u.daily_days} দিন) · শ্রোতাকে দেওয়া হয়েছে {taka(u.daily_cost)}</p>
              <p className="text-xs">অ্যাডমিনের ফ্রি অফার: <b>{mins(u.offer_seconds)}</b> · শ্রোতাকে দেওয়া হয়েছে {taka(u.offer_cost)}</p>
              {u.web?.fp && <p className="text-xs text-ink-soft">ওয়েব ফোন ছাপ (অতিথি পেজের) {u.web.fp.slice(0, 8)} — এটা উপরের ফোন ছাপ থেকে আলাদা পদ্ধতির নম্বর।</p>}
              {(u.ip || u.web?.ip) && <p className="text-xs text-ink-soft">IP {u.web?.ip ?? u.ip}{area(u.web) ? ` · আনুমানিক এলাকা: ${area(u.web)}` : ''}{u.web?.info?.model ? ` · ${u.web.info.model}` : ''}</p>}
              <p className="text-xs text-ink-soft">
                {[u.rejected_deposits ? `ভুল/বাতিল ট্রানজেকশন ${u.rejected_deposits}` : '', u.chat_violations ? `চ্যাট নিয়ম ভাঙা ${u.chat_violations}` : '', u.chat_suspensions ? `চ্যাট বন্ধ ${u.chat_suspensions} বার` : '',
                  u.reports ? `রিপোর্ট ${u.reports}` : '', u.blocks_received ? `ব্লক খেয়েছে ${u.blocks_received}` : ''].filter(Boolean).join(' · ') || 'কোনো অভিযোগ নেই'}
              </p>
              <div className="mt-1 grid gap-2">
                <label className="flex items-center justify-between gap-2 text-xs font-semibold">রোজকার ফ্রি মিনিট চালু
                  <Switch label="ফ্রি মিনিট" checked={!u.free_off} onChange={v => { setDone(''); setError(''); setPending({ t: 'free', hash: p.device_hash, users: [u], off: !v }); }} /></label>
                <label className="flex items-center justify-between gap-2 text-xs font-semibold">অ্যাকাউন্ট ব্লক
                  <Switch label="ব্লক" checked={u.blocked} onChange={v => { setDone(''); setError(''); setPending({ t: 'block', hash: p.device_hash, user: u, blocked: v }); }} /></label>
              </div>
            </div>)}
            <div className="grid gap-2 rounded-xl border border-line p-3">
              <p className="text-xs text-ink-soft">ফ্রি বন্ধ করলে শুধু রোজকার ১ মিনিটের ফ্রি বন্ধ হয়। অ্যাডমিনের ফ্রি অফার (Guest ফ্রি মোড) বন্ধ হয় না, সেটা সবার জন্য আলাদা চলে।</p>
              <label className="flex items-center justify-between gap-2 text-xs font-semibold">এই ফোনের সবার রোজকার ফ্রি মিনিট চালু
                <Switch label="সবার ফ্রি মিনিট" checked={on.length === p.users.length} onChange={v => { setDone(''); setError(''); setPending({ t: 'free', hash: p.device_hash, users: v ? p.users.filter(u => u.free_off) : on, off: !v }); }} /></label>
              <div className="grid gap-2 rounded-xl bg-surface-2 p-3">
                <label className="flex items-center justify-between gap-2 text-xs font-semibold">এই ফোন থেকে নতুন অ্যাকাউন্ট বন্ধ (সাসপেন্ড)
                  <Switch label="ফোন সাসপেন্ড" checked={!!p.suspend} onChange={v => {
                    setDone(''); setError('');
                    const per = periodOf(p.device_hash);
                    const until = !v || per === '' ? null : /^\d+$/.test(per) ? new Date(Date.now() + Number(per) * 86400000).toISOString() : new Date(`${per}T23:59:59+06:00`).toISOString();
                    const label = per === '' ? 'আমি না খোলা পর্যন্ত' : /^\d+$/.test(per) ? `${per} দিন` : `${per} পর্যন্ত`;
                    setPending({ t: 'suspend', hash: p.device_hash, on: v, until, label });
                  }} /></label>
                {!p.suspend && <div role="group" aria-label="কত দিনের জন্য" className="flex flex-wrap items-center gap-2">
                  {([['', 'আমি না খোলা পর্যন্ত'], ['1', '১ দিন'], ['7', '৭ দিন'], ['30', '৩০ দিন']] as const).map(([v, l]) => <button key={v} type="button" aria-pressed={periodOf(p.device_hash) === v}
                    onClick={() => setPeriod(x => ({ ...x, [p.device_hash]: v }))} className={`rounded-xl border px-2.5 py-1 text-xs font-semibold ${periodOf(p.device_hash) === v ? 'border-primary bg-primary/10 text-primary-ink' : 'border-line text-ink-soft'}`}>{l}</button>)}
                  <input type="date" aria-label="নিজের তারিখ" min={new Date(Date.now() + 6 * 3600_000 + 86400000).toISOString().slice(0, 10)} value={/^\d{4}-/.test(periodOf(p.device_hash)) ? periodOf(p.device_hash) : ''}
                    onChange={e => setPeriod(x => ({ ...x, [p.device_hash]: e.target.value }))} className="rounded-lg border border-line bg-surface px-2 py-1 text-xs text-ink" />
                </div>}
                <p className="text-xs text-ink-soft">চালু থাকলে এই ফোন থেকে নতুন অ্যাকাউন্ট খোলা যাবে না। আগের অ্যাকাউন্ট আলাদা সুইচে ব্লক হয়। সময় শেষ হলে নিজে থেকে খুলে যায়।</p>
              </div>
              <label className="flex items-center justify-between gap-2 text-xs font-semibold">এই ফোন "ঠিক আছে"
                <Switch label="ঠিক আছে" checked={p.ok} onChange={v => { setDone(''); setError(''); setPending({ t: 'ok', hash: p.device_hash, ok: v }); }} /></label>
              {p.ok && p.ok_reason && <p className="text-xs text-ink-soft">কারণ: {p.ok_reason}</p>}
              <Button variant="secondary" onClick={() => { setDone(''); setError(''); setPending({ t: 'note', hash: p.device_hash }); }}>নোট লিখুন</Button>
            </div>
            {p.events.length > 0 && <ul className="grid gap-1 text-xs text-ink-soft">
              {p.events.map((e, i) => <li key={i}><b className="text-ink">{EV[e.kind] ?? e.kind}</b>{e.user_id ? ` · ${p.users.find(u => u.id === e.user_id)?.nickname ?? ''}` : ''}: {e.detail} · {e.by} · {dhakaTime(e.at)}</li>)}
            </ul>}
          </div>}
        </Card>;
      })}
    {data && (offset > 0 || data.has_more) && <div className="flex gap-2">
      <Button variant="ghost" className="flex-1" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>আগের</Button>
      <Button variant="ghost" className="flex-1" disabled={!data.has_more} onClick={() => setOffset(offset + PAGE)}>পরের</Button>
    </div>}
    <ReasonDialog open={!!pending} title={title} summary={summary} reasons={REASONS} confirmLabel="নিশ্চিত" busy={busy} error={error}
      danger={pending?.t === 'block' && pending.blocked} onConfirm={r => void run(r)} onClose={() => { setPending(null); setError(''); }} />
  </div>;
}
