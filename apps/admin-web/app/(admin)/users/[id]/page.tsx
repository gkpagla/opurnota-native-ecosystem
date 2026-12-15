'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft } from 'lucide-react';
import { RequirePermission } from '@/src/components/AdminShell';
import { WalletCredit } from '@/src/components/WalletCredit';
import { useAdminSession } from '@/src/lib/admin-session';
import { dhakaTime, ROLE_NAMES, taka } from '@/src/lib/format';
import { getSupabase } from '@/src/lib/supabase';
import { Badge, Button, Card, Notice, PageHeader } from '@/src/ui/primitives';
import { ReasonDialog } from '@/src/ui/ReasonDialog';

/** Shape of the live public.admin_user_profile(p_user) jsonb. */
interface UserProfile {
  id: string;
  nickname: string;
  role: 'a' | 'b' | 'admin';
  is_verified: boolean;
  avatar_url: string | null;
  language: string | null;
  registered_at: string;
  phone: string | null;
  email: string | null;
  balance: number;
  total_earned: number;
  total_spent: number;
  status: 'active' | 'closed' | 'suspended' | 'restricted';
  suspension: { suspended: boolean; reason: string | null; at: string; actor_id: string } | null;
}

const STATUS: Record<UserProfile['status'], { label: string; tone: 'ok' | 'warn' | 'danger' }> = {
  active: { label: "সক্রিয়", tone: 'ok' },
  suspended: { label: "স্থগিত", tone: 'warn' },
  closed: { label: "বন্ধ", tone: 'danger' },
  restricted: { label: "সীমিত", tone: 'danger' },
};

type PendingAction = 'suspend' | 'unsuspend' | 'verify' | 'unverify';

export default function UserDetailPage() {
  return (
    <RequirePermission permission="users.read">
      <UserDetail />
    </RequirePermission>
  );
}

function UserDetail() {
  const { id } = useParams<{ id: string }>();
  const { can } = useAdminSession();
  const [user, setUser] = useState<UserProfile | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState<{ tone: 'ok' | 'warn'; text: string } | null>(null);

  const load = useCallback(async () => {
    const { data, error: loadError } = await getSupabase().rpc('admin_user_profile', { p_user: id });
    setFailed(Boolean(loadError));
    setUser(loadError ? null : ((data as UserProfile | null) ?? null));
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  async function confirm(reason: string) {
    if (!user || !pending) return;
    setBusy(true);
    setError('');
    const supabase = getSupabase();
    // Checked RPCs: users.manage + reason + the unchanged live RPC + audit entry, one transaction.
    const result =
      pending === 'suspend' || pending === 'unsuspend'
        ? await supabase.rpc('admin_set_suspended_checked', { p_user: user.id, p_suspended: pending === 'suspend', p_reason: reason })
        : await supabase.rpc('admin_set_verified_checked', { p_user: user.id, p_verified: pending === 'verify', p_reason: reason });
    setBusy(false);
    if (result.error) {
      setError(/Permission/.test(result.error.message) ? 'এই কাজের অনুমতি আপনার নেই।' : 'পরিবর্তন করা যায়নি। আবার লোড করে চেষ্টা করুন।');
      return;
    }
    setPending(null);
    setMessage({ tone: 'ok', text: "পরিবর্তন সংরক্ষণ হয়েছে, নিরীক্ষা লগে লেখা হয়েছে." });
    await load();
  }

  const manage = can('users.manage');

  return (
    <>
      <Link href="/users" className="mb-4 inline-flex items-center gap-1 text-sm font-semibold text-primary-ink">
        <ChevronLeft size={16} /> ব্যবহারকারী তালিকা
      </Link>
      {user === undefined ? (
        <p role="status" className="text-sm text-ink-soft">লোড হচ্ছে…</p>
      ) : failed || !user ? (
        <Notice tone="danger">প্রোফাইল লোড করা যায়নি বা ব্যবহারকারী নেই.</Notice>
      ) : (
        <>
          <PageHeader
            title={user.nickname}
            description={user.id}
            actions={<Badge tone={STATUS[user.status].tone}>{STATUS[user.status].label}</Badge>}
          />
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
            <Card>
              <dl className="grid gap-4 text-sm sm:grid-cols-2">
                {[
                  ['Group', ROLE_NAMES[user.role]],
                  ['Verified', user.is_verified ? 'Haan' : 'Na'],
                  ['Registration (Dhaka)', dhakaTime(user.registered_at)],
                  ['Phone', user.phone],
                  ['Email', user.email],
                  ['Language', user.language],
                ].map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-xs text-ink-soft">{label}</dt>
                    <dd className="mt-0.5 break-words font-semibold">{value || '—'}</dd>
                  </div>
                ))}
              </dl>
              <dl className="mt-5 grid grid-cols-3 gap-2 text-center">
                {[
                  ['Balance', user.balance],
                  ['Earned', user.total_earned],
                  ['Spent', user.total_spent],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-xl bg-surface-2 p-3">
                    <dt className="text-xs text-ink-soft">{label}</dt>
                    <dd className="mt-1 text-base font-bold tabular-nums">{taka(Number(value))}</dd>
                  </div>
                ))}
              </dl>
              {user.suspension && (
                <div className="mt-5 rounded-xl border border-line p-3 text-xs">
                  <p className="font-bold">{user.suspension.suspended ? "সর্বশেষ স্থগিত" : "সর্বশেষ আবার চালু"}</p>
                  <p className="text-ink-soft">{dhakaTime(user.suspension.at)} · অ্যাডমিন {user.suspension.actor_id.slice(0, 8)}</p>
                  {user.suspension.reason && <p className="mt-1 whitespace-pre-wrap">কারণ: {user.suspension.reason}</p>}
                </div>
              )}
            </Card>

            <Card className="grid content-start gap-3">
              <h2 className="text-sm font-bold">অ্যাকাউন্ট পদক্ষেপ</h2>
              {message && <Notice tone={message.tone}>{message.text}</Notice>}
              {!manage ? (
                <p className="text-sm text-ink-soft">আপনার শুধু দেখার অনুমতি আছে.</p>
              ) : user.role === 'admin' ? (
                <p className="text-sm text-ink-soft">অ্যাডমিন অ্যাকাউন্ট এখানে বদলানো যায় না. কর্মীদের ভূমিকা পৃষ্ঠা দেখুন.</p>
              ) : (
                <>
                  {user.status === 'active' && <Button variant="danger" onClick={() => setPending('suspend')}>স্থগিত করুন</Button>}
                  {user.status === 'suspended' && <Button onClick={() => setPending('unsuspend')}>আবার চালু করুন</Button>}
                  <Button variant="secondary" onClick={() => setPending(user.is_verified ? 'unverify' : 'verify')}>
                    {user.is_verified ? "যাচাইকৃত তুলে nin" : "যাচাইকৃত mark করুন"}
                  </Button>
                  <p className="text-xs text-ink-soft">
                    চ্যাট আর permanent close এখনও লাইভ অ্যাডমিন-এ (admin.opurnota.app).
                  </p>
                </>
              )}
              {user.role === 'a' && can('wallet.adjust') && (
                <WalletCredit userId={user.id} nickname={user.nickname} onDone={() => void load()} />
              )}
            </Card>
          </div>
          <ReasonDialog
            open={pending !== null}
            title={
              pending === 'suspend' ? "অ্যাকাউন্ট স্থগিত করবেন?" :
              pending === 'unsuspend' ? "অ্যাকাউন্ট আবার চালু করবেন?" :
              pending === 'verify' ? "যাচাইকৃত mark করবেন?" : "যাচাইকৃত তুলে নেবেন?"
            }
            summary={
              pending === 'suspend'
                ? `${user.nickname}: কল, অনুরোধ আর presence বন্ধ হবে (লাইভ rule).`
                : `${user.nickname} (${ROLE_NAMES[user.role]})`
            }
            danger={pending === 'suspend'}
            busy={busy}
            error={error}
            onConfirm={(reason) => void confirm(reason)}
            onClose={() => { setPending(null); setError(''); }}
          />
        </>
      )}
    </>
  );
}
