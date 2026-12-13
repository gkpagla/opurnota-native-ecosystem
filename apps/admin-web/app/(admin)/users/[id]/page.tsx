'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft } from 'lucide-react';
import { RequirePermission } from '@/src/components/AdminShell';
import { WalletCredit } from '@/src/components/WalletCredit';
import { useAdminSession } from '@/src/lib/admin-session';
import { recordClientAudit, type ClientAuditAction } from '@/src/lib/audit';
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
  active: { label: 'Active', tone: 'ok' },
  suspended: { label: 'Suspended', tone: 'warn' },
  closed: { label: 'Closed', tone: 'danger' },
  restricted: { label: 'Restricted', tone: 'danger' },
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
    // Existing live RPCs, called exactly as the live admin calls them.
    const result =
      pending === 'suspend' || pending === 'unsuspend'
        ? await supabase.rpc('admin_set_account_suspended', {
            p_user: user.id,
            p_suspended: pending === 'suspend',
            p_reason: pending === 'suspend' ? reason : null,
          })
        : await supabase.rpc('admin_set_user_verified', { p_user_id: user.id, p_verified: pending === 'verify' });
    if (result.error) {
      setBusy(false);
      setError('Change kora jayni. Refresh kore abar try korun.');
      return;
    }
    const action: ClientAuditAction = `account.${pending}`;
    const audited = await recordClientAudit({
      action,
      targetType: 'account',
      targetId: user.id,
      reason,
      before: { status: user.status, is_verified: user.is_verified },
      after: pending === 'suspend' || pending === 'unsuspend'
        ? { status: pending === 'suspend' ? 'suspended' : 'active' }
        : { is_verified: pending === 'verify' },
    });
    setBusy(false);
    setPending(null);
    setMessage(audited ? { tone: 'ok', text: 'Change save hoyeche, audit log-e lekha hoyeche.' } : { tone: 'warn', text: 'Change save hoyeche, kintu audit entry lekha jayni (migration apply hoyeche kina dekhun).' });
    await load();
  }

  const manage = can('users.manage');

  return (
    <>
      <Link href="/users" className="mb-4 inline-flex items-center gap-1 text-sm font-semibold text-primary-ink">
        <ChevronLeft size={16} /> User list
      </Link>
      {user === undefined ? (
        <p role="status" className="text-sm text-ink-soft">Load hocche…</p>
      ) : failed || !user ? (
        <Notice tone="danger">Profile load kora jayni ba user nei.</Notice>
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
                  <p className="font-bold">{user.suspension.suspended ? 'Shorboshesh suspend' : 'Shorboshesh abar chalu'}</p>
                  <p className="text-ink-soft">{dhakaTime(user.suspension.at)} · admin {user.suspension.actor_id.slice(0, 8)}</p>
                  {user.suspension.reason && <p className="mt-1 whitespace-pre-wrap">Karon: {user.suspension.reason}</p>}
                </div>
              )}
            </Card>

            <Card className="grid content-start gap-3">
              <h2 className="text-sm font-bold">Account action</h2>
              {message && <Notice tone={message.tone}>{message.text}</Notice>}
              {!manage ? (
                <p className="text-sm text-ink-soft">Apnar shudhu dekhar permission ache.</p>
              ) : user.role === 'admin' ? (
                <p className="text-sm text-ink-soft">Admin account ekhane bodlano jay na. Staff roles page dekhun.</p>
              ) : (
                <>
                  {user.status === 'active' && <Button variant="danger" onClick={() => setPending('suspend')}>Suspend korun</Button>}
                  {user.status === 'suspended' && <Button onClick={() => setPending('unsuspend')}>Abar chalu korun</Button>}
                  <Button variant="secondary" onClick={() => setPending(user.is_verified ? 'unverify' : 'verify')}>
                    {user.is_verified ? 'Verified tule nin' : 'Verified mark korun'}
                  </Button>
                  <p className="text-xs text-ink-soft">
                    Chat ar permanent close ekhono live admin-e (admin.opurnota.app).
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
              pending === 'suspend' ? 'Account suspend korben?' :
              pending === 'unsuspend' ? 'Account abar chalu korben?' :
              pending === 'verify' ? 'Verified mark korben?' : 'Verified tule niben?'
            }
            summary={
              pending === 'suspend'
                ? `${user.nickname}: call, request ar presence bondho hobe (live rule).`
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
