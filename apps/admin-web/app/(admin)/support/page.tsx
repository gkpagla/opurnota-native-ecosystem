'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowRight, Search } from 'lucide-react';
import { RequirePermission } from '@/src/components/AdminShell';
import { AdminSupportPush } from '@/src/components/AdminSupportPush';
import { getSupabase } from '@/src/lib/supabase';
import { Badge, Button, Card, EmptyState, Input, Notice, PageHeader, Select } from '@/src/ui/primitives';
import { useKeptState } from '@/src/lib/nav';

type Thread = { user_id: string; nickname: string; role: string; body: string; kind: string; created_at: string;
  sender: 'user' | 'admin' | 'system'; unread: number; resolved: boolean; awaiting: boolean };
const kinds: Record<string, string> = { message: 'সাধারণ বার্তা', payment: 'পেমেন্ট', withdrawal: 'উত্তোলন', report: 'রিপোর্ট' };
const pageSize = 50;
const dhakaDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit' });
const shortTime = new Intl.DateTimeFormat('bn-BD', { timeZone: 'Asia/Dhaka', hour: 'numeric', minute: '2-digit' });
const shortDate = new Intl.DateTimeFormat('bn-BD', { timeZone: 'Asia/Dhaka', day: 'numeric', month: 'short' });
function inboxTime(iso: string) {
  const date = new Date(iso);
  return dhakaDay.format(date) === dhakaDay.format(new Date()) ? shortTime.format(date) : shortDate.format(date);
}

export default function SupportInboxPage() {
  return <RequirePermission permission="support.manage"><SupportInbox /></RequirePermission>;
}

function SupportInbox() {
  const [rows, setRows] = useState<Thread[]>([]);
  const [offset, setOffset] = useKeptState('offset', 0);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useKeptState('search', '');
  const [role, setRole] = useKeptState('role', '');
  const [status, setStatus] = useKeptState('status', '');
  const [kind, setKind] = useKeptState('kind', '');
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let alive = true;
    let request = 0;
    const db = getSupabase();
    const load = async () => {
      const seq = ++request;
      const { data, error } = await db.rpc('admin_support_inbox', {
        p_search: search.trim(), p_role: role, p_status: status, p_kind: kind, p_offset: offset,
      });
      if (!alive || seq !== request) return;
      setFailed(Boolean(error));
      setRows((data ?? []) as Thread[]);
      setLoading(false);
    };
    setLoading(true);
    const initial = setTimeout(() => void load(), 200);
    const poll = setInterval(() => { if (!document.hidden) void load(); }, 15_000);
    return () => { alive = false; clearTimeout(initial); clearInterval(poll); };
  }, [offset, search, role, status, kind, refresh]);

  return <>
    <PageHeader title="সাপোর্ট ইনবক্স" description="বার্তা, উত্তর ও পেমেন্ট রিকুয়েস্ট এক জায়গায় দেখুন।" />
    <div className="grid gap-4">
      <Link href="/support/welcome" className="font-semibold text-primary-ink">স্বাগত বার্তা (নতুন গেস্টকে অটো মেসেজ) →</Link>
      <AdminSupportPush />
      <div className="relative">
        <Search size={18} aria-hidden className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-soft" />
        <Input className="min-h-12 rounded-2xl pl-11" aria-label="নাম বা মোবাইল নম্বর" placeholder="নাম বা মোবাইল নম্বর লিখুন" value={search}
          onChange={e => { setOffset(0); setSearch(e.target.value); }} />
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Select aria-label="বার্তার অবস্থা" value={status} onChange={e => { setOffset(0); setStatus(e.target.value); }}>
          <option value="">সব চ্যাট</option><option value="unread">অপঠিত</option>
          <option value="awaiting">উত্তরের অপেক্ষায়</option><option value="resolved">সমাধান হয়েছে</option>
        </Select>
        <Select aria-label="ব্যবহারকারীর ধরন" value={role} onChange={e => { setOffset(0); setRole(e.target.value); }}>
          <option value="">গেস্ট ও শ্রোতা</option><option value="a">গেস্ট</option><option value="b">শ্রোতা</option>
        </Select>
        <Select aria-label="বার্তার ধরন" value={kind} onChange={e => { setOffset(0); setKind(e.target.value); }}>
          <option value="">সব ধরনের বার্তা</option>
          {Object.entries(kinds).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </Select>
      </div>
      {failed && <Notice tone="danger">চ্যাট তালিকা লোড হয়নি। <Button variant="secondary" onClick={() => setRefresh(n => n + 1)}>আবার চেষ্টা করুন</Button></Notice>}
      {loading ? <p role="status">লোড হচ্ছে…</p> : !failed && !rows.length ? <EmptyState>এই ফিল্টারে কোনো চ্যাট নেই।</EmptyState> :
        <Card className="divide-y divide-line !p-0 overflow-hidden">
          {rows.slice(0, pageSize).map(row => (
            <Link key={row.user_id} href={'/support/' + row.user_id} className="flex min-h-24 items-center gap-3 px-4 py-3 transition hover:bg-surface-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary sm:px-5">
              <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-full bg-primary/15 text-base font-bold text-primary-ink">
                {row.nickname.trim().charAt(0) || '•'}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-start gap-2">
                  <span className={`min-w-0 truncate text-base ${row.unread ? 'font-bold text-primary-ink' : 'font-semibold'}`}>{row.nickname}</span>
                  <time dateTime={row.created_at} className="ml-auto shrink-0 text-xs text-ink-soft">{inboxTime(row.created_at)}</time>
                </div>
                <p className={`mt-1 truncate text-sm ${row.unread ? 'font-semibold text-ink' : 'text-ink-soft'}`}>
                  {row.sender === 'admin' ? 'অ্যাডমিন: ' : row.sender === 'system' ? 'সিস্টেম: ' : ''}{row.body}
                </p>
                <div className="mt-1.5 flex items-center gap-2 text-xs text-ink-soft">
                  <span>{row.role === 'b' ? 'শ্রোতা' : 'গেস্ট'}</span><span aria-hidden>·</span>
                  <span>{kinds[row.kind] ?? 'বার্তা'}</span>
                  <span className="ml-auto max-w-24 truncate text-right sm:max-w-none">{row.resolved ? 'সমাধান হয়েছে' : row.awaiting ? 'উত্তরের অপেক্ষায়' : 'উত্তর দেওয়া হয়েছে'}</span>
                  {row.unread > 0 && <Badge tone="warn">{row.unread.toLocaleString('bn-BD')}</Badge>}
                </div>
              </div>
              <ArrowRight size={16} className="hidden shrink-0 text-ink-soft sm:block" aria-hidden />
            </Link>
          ))}
        </Card>}
      <div className="flex justify-between">
        <Button variant="secondary" disabled={loading || !offset} onClick={() => setOffset(n => Math.max(0, n - pageSize))}>আগের পৃষ্ঠা</Button>
        <Button variant="secondary" disabled={loading || rows.length <= pageSize} onClick={() => setOffset(n => n + pageSize)}>পরের পৃষ্ঠা</Button>
      </div>
    </div>
  </>;
}
