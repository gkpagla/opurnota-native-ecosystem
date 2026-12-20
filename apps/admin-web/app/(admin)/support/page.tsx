'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { RequirePermission } from '@/src/components/AdminShell';
import { AdminSupportPush } from '@/src/components/AdminSupportPush';
import { getSupabase } from '@/src/lib/supabase';
import { dhakaTime } from '@/src/lib/format';
import { Badge, Button, Card, EmptyState, Input, Notice, PageHeader, Select } from '@/src/ui/primitives';

type Thread = { user_id: string; nickname: string; role: string; body: string; kind: string; created_at: string;
  sender: 'user' | 'admin' | 'system'; unread: number; resolved: boolean; awaiting: boolean };
const kinds: Record<string, string> = { message: 'সাধারণ বার্তা', payment: 'পেমেন্ট', withdrawal: 'উত্তোলন', report: 'রিপোর্ট' };
const pageSize = 50;

export default function SupportInboxPage() {
  return <RequirePermission permission="users.read"><SupportInbox /></RequirePermission>;
}

function SupportInbox() {
  const [rows, setRows] = useState<Thread[]>([]);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState('');
  const [role, setRole] = useState('');
  const [status, setStatus] = useState('');
  const [kind, setKind] = useState('');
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
    <div className="grid gap-3">
      <AdminSupportPush />
      <Input aria-label="নাম বা মোবাইল নম্বর" placeholder="নাম বা মোবাইল নম্বর লিখুন" value={search}
        onChange={e => { setOffset(0); setSearch(e.target.value); }} />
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
        <Card className="divide-y divide-line">
          {rows.slice(0, pageSize).map(row => (
            <Link key={row.user_id} href={'/support/' + row.user_id} className="block py-3 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className={row.unread ? 'font-bold text-primary-ink' : 'font-semibold'}>{row.nickname}</span>
                <Badge>{row.role === 'b' ? 'শ্রোতা' : 'গেস্ট'}</Badge>
                {row.unread > 0 && <Badge tone="warn">{row.unread.toLocaleString('bn-BD')} অপঠিত</Badge>}
                <time className="ml-auto text-xs text-ink-soft">{dhakaTime(row.created_at)}</time>
              </div>
              <p className="mt-1 truncate text-sm">{row.sender === 'admin' ? 'অ্যাডমিন' : row.sender === 'system' ? 'সিস্টেম' : 'ব্যবহারকারী'}: {row.body}</p>
              <p className="mt-1 text-xs text-ink-soft">{kinds[row.kind]} · {row.resolved ? 'সমাধান হয়েছে' : row.awaiting ? 'উত্তরের অপেক্ষায়' : 'উত্তর দেওয়া হয়েছে'}</p>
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
