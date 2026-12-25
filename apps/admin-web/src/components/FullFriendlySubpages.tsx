'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { RequirePermission } from './AdminShell';
import { dhakaTime, taka } from '@/src/lib/format';
import { getSupabase } from '@/src/lib/supabase';
import { Button, Card, Notice, PageHeader } from '@/src/ui/primitives';
import type { History, Overview } from './FullFriendlySessions';

// Sub-pages of Full Friendly Session. Data loads once on open and on the refresh button (no polling).
function Shell({ title, description, children, load, loading, error }: { title: string; description: string; children: ReactNode; load: () => void; loading: boolean; error: string }) {
  return <RequirePermission permission="rates.read"><div className="grid gap-3">
    <PageHeader title={title} description={description} actions={<>
      <Link href="/full-friendly-session" className="inline-flex min-h-10 items-center rounded-xl border border-line bg-surface px-4 text-sm text-ink hover:bg-surface-2">← Full Friendly Session</Link>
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
  return <Shell title="ইতিহাস" description="Full Friendly Session এর কল এবং শ্রোতার চালু/বন্ধের তালিকা।" load={load} loading={loading} error={error}>
    <Card className="grid gap-3">
      <h2 className="font-bold">সেশন কল ({h?.calls.length ?? 0})</h2>
      <div className="grid gap-2">{(h?.calls ?? []).map((c, i) => <div key={i} className="rounded-2xl border border-line bg-surface-2 p-3 text-sm">
        <p className="font-semibold text-ink">{c.guest || 'গেস্ট'} → {c.listener || 'শ্রোতা'} · {c.name}</p>
        <p className="text-ink-soft">{dhakaTime(c.at)} · {c.state === 'closed' ? 'শেষ' : 'চলমান'} · {Math.round((c.connected_seconds ?? 0) / 60)}/{c.seconds / 60} মিনিট</p>
        <p className="text-ink-soft">গেস্ট দিয়েছে {taka(c.charged)}{c.refunded ? ` (ফেরত ${taka(c.refunded)})` : ''} · শ্রোতা পেয়েছে {taka(c.earned)}</p>
      </div>)}{h && !h.calls.length && <p className="text-sm text-ink-soft">এখনো কোনো সেশন কল হয়নি।</p>}</div>
    </Card>
    <Card className="grid gap-3">
      <h2 className="font-bold">শ্রোতার চালু/বন্ধ ({h?.log.length ?? 0})</h2>
      <div className="grid gap-2">{(h?.log ?? []).map((l, i) => <p key={i} className="rounded-2xl border border-line bg-surface-2 px-4 py-2 text-sm text-ink">{dhakaTime(l.at)} · {l.nickname || 'শ্রোতা'} · {l.action === 'on' ? 'শর্ত মেনে চালু করেছেন' : 'বন্ধ করেছেন'}</p>)}
      {h && !h.log.length && <p className="text-sm text-ink-soft">এখনো কেউ চালু করেননি।</p>}</div>
    </Card>
  </Shell>;
}
