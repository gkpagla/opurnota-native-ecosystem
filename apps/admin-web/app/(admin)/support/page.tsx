'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { RequirePermission } from '@/src/components/AdminShell';
import { getSupabase } from '@/src/lib/supabase';
import { dhakaTime } from '@/src/lib/format';
import { Button, Card, EmptyState, Notice, PageHeader } from '@/src/ui/primitives';

type Thread = { user_id: string; nickname: string; last_message_at: string | null };

export default function SupportInboxPage() {
  return <RequirePermission permission="users.read"><SupportInbox /></RequirePermission>;
}

function SupportInbox() {
  const [rows, setRows] = useState<Thread[]>([]);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    const { data, error } = await getSupabase().from('support_threads')
      .select('user_id,nickname,last_message_at').order('last_message_at', { ascending: false, nullsFirst: false })
      .order('user_id').range(offset, offset + 49);
    setFailed(Boolean(error)); setRows((data ?? []) as Thread[]); setLoading(false);
  }, [offset]);

  useEffect(() => {
    setLoading(true); void load();
    const db = getSupabase();
    const channel = db.channel('admin-support-inbox')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'support_threads' }, () => { void load(); })
      .subscribe(state => { if (state === 'SUBSCRIBED') void load(); });
    return () => { void db.removeChannel(channel); };
  }, [load]);

  return <>
    <PageHeader title="সাপোর্ট চ্যাট" description="গেস্ট ও শ্রোতার ব্যক্তিগত বার্তা এবং পেমেন্ট রিকুয়েস্ট দেখুন।" />
    <div className="grid gap-3">
      <Button variant="secondary" onClick={() => void load()}>রিফ্রেশ</Button>
      {failed && <Notice tone="danger">চ্যাট তালিকা লোড হয়নি। অনুমতি ও সংযোগ দেখুন।</Notice>}
      {loading ? <p role="status">লোড হচ্ছে…</p> : !failed && !rows.length ? <EmptyState>এখনও কোনো সাপোর্ট চ্যাট নেই।</EmptyState> :
        rows.map(row => <Card key={row.user_id}>
          <Link href={'/users/' + row.user_id} className="flex flex-wrap items-center justify-between gap-2 font-semibold text-primary-ink">
            <span>{row.nickname}</span><span className="text-sm">{row.last_message_at ? dhakaTime(row.last_message_at) : ''} · চ্যাট খুলুন</span>
          </Link>
        </Card>)}
      <div className="flex justify-between">
        <Button variant="secondary" disabled={!offset} onClick={() => setOffset(Math.max(0, offset - 50))}>আগের পৃষ্ঠা</Button>
        <Button variant="secondary" disabled={rows.length < 50} onClick={() => setOffset(offset + 50)}>পরের পৃষ্ঠা</Button>
      </div>
    </div>
  </>;
}
