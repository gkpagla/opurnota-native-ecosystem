'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { RequirePermission } from '@/src/components/AdminShell';
import { UserSupportChat } from '@/src/components/UserSupportChat';
import { getSupabase } from '@/src/lib/supabase';
import { Notice, PageHeader } from '@/src/ui/primitives';
import { BackLink } from '@/src/lib/nav';

export default function SupportConversationPage() {
  const { id } = useParams<{ id: string }>();
  return <RequirePermission permission="support.manage"><Conversation key={id} id={id} /></RequirePermission>;
}

function Conversation({ id }: { id: string }) {
  const [thread, setThread] = useState<{ nickname: string } | null>();
  const [isGuest, setIsGuest] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    const load = async () => {
      const db = getSupabase();
      const [{ data, error }, profile] = await Promise.all([
        db.from('support_threads').select('nickname').eq('user_id', id).maybeSingle(),
        db.rpc('admin_user_profile', { p_user: id }),
      ]);
      if (!active) return;
      setFailed(Boolean(error));
      setThread(data);
      setIsGuest(!profile.error && profile.data?.role === 'a');
    };
    void load();
    return () => { active = false; };
  }, [id]);
  return <>
    {!thread && <BackLink fallback="/support" className="inline-flex min-h-11 items-center text-sm font-semibold text-primary-ink">
      ← সাপোর্ট ইনবক্সে ফিরুন
    </BackLink>}
    <PageHeader title={thread?.nickname || 'সাপোর্ট চ্যাট'} />
    {failed ? <Notice tone="danger">চ্যাট লোড হয়নি। আবার চেষ্টা করুন।</Notice>
      : thread === undefined ? <p role="status">লোড হচ্ছে…</p>
      : thread === null ? <Notice>চ্যাট পাওয়া যায়নি।</Notice>
      : <UserSupportChat userId={id} expanded inboxHref="/support" allowTemporaryPayment={isGuest} />}
  </>;
}
