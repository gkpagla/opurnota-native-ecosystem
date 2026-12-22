'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft } from 'lucide-react';
import { whatsappNumber } from '@/src/lib/whatsapp';
import { RequirePermission } from '@/src/components/AdminShell';
import { UserSupportChat } from '@/src/components/UserSupportChat';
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
  active: { label: "Active", tone: 'ok' },
  suspended: { label: "Suspended", tone: 'warn' },
  closed: { label: "Off", tone: 'danger' },
  restricted: { label: "Limited", tone: 'danger' },
};

type PendingAction = 'suspend' | 'unsuspend' | 'verify' | 'unverify' | 'delete';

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
  const [phoneTyped, setPhoneTyped] = useState('');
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
    if (pending === 'delete') {
      const del = await supabase.rpc('admin_delete_user_checked', { p_user: user.id, p_phone_confirm: phoneTyped, p_reason: reason });
      setBusy(false);
      if (del.error) {
        const m = del.error.message;
        setError(/phone_mismatch/.test(m) ? 'Phone number does not match.' : /active_call/.test(m) ? 'Active call chole — shesh hole abar try korun.' : /active_booking/.test(m) ? 'Confirmed/active booking ache — age shesh korun.' : /pending_payout/.test(m) ? 'Pending payout/withdraw request ache — age sompurno korun.' : /Permission/.test(m) ? 'You do not have permission for this action.' : 'Could not delete. Reload and try again.');
        return;
      }
      setPending(null);
      setPhoneTyped('');
      setMessage({ tone: 'ok', text: 'User permanently deleted. Audit log e likha holo.' });
      await load();
      return;
    }
    const result =
      pending === 'suspend' || pending === 'unsuspend'
        ? await supabase.rpc('admin_set_suspended_checked', { p_user: user.id, p_suspended: pending === 'suspend', p_reason: reason })
        : await supabase.rpc('admin_set_verified_checked', { p_user: user.id, p_verified: pending === 'verify', p_reason: reason });
    setBusy(false);
    if (result.error) {
      setError(/Permission/.test(result.error.message) ? 'You do not have permission for this action.' : 'Could not change. Reload and try again.');
      return;
    }
    setPending(null);
    setMessage({ tone: 'ok', text: "Change saved and written to the audit log." });
    await load();
  }

  const manage = can('users.manage');

  return (
    <>
      <Link href="/users" className="mb-4 inline-flex items-center gap-1 text-sm font-semibold text-primary-ink">
        <ChevronLeft size={16} /> User list
      </Link>
      {user === undefined ? (
        <p role="status" className="text-sm text-ink-soft">Loading…</p>
      ) : failed || !user ? (
        <Notice tone="danger">Could not load the profile or the user does not exist.</Notice>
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
                  ['Email', user.email],
                  ['Language', user.language],
                ].map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-xs text-ink-soft">{label}</dt>
                    <dd className="mt-0.5 break-words font-semibold">{value || '—'}</dd>
                  </div>
                ))}
                <div>
                  <dt className="text-xs text-ink-soft">Phone</dt>
                  <dd className="mt-0.5 flex flex-wrap items-center gap-2 font-semibold">
                    <span>{user.phone || '—'}</span>
                    {whatsappNumber(user.phone) && (
                      <details className="rounded-lg bg-green-100 px-2 py-1 text-xs text-green-800">
                        <summary className="cursor-pointer">WhatsApp</summary>
                        <div className="mt-1 flex flex-wrap gap-2">
                          {([['Personal', 'com.whatsapp'], ['Business', 'com.whatsapp.w4b']] as const).map(([label, packageName]) => (
                            <a key={packageName} href={`https://wa.me/${whatsappNumber(user.phone)}`}
                              target="_blank" rel="noopener noreferrer"
                              onClick={(event) => {
                                if (!/Android/i.test(navigator.userAgent)) return;
                                event.preventDefault();
                                const phone = whatsappNumber(user.phone);
                                if (phone) window.location.assign(`intent://wa.me/${phone}#Intent;scheme=https;package=${packageName};end`);
                              }}
                              className="rounded bg-white/70 px-2 py-1 hover:bg-white">
                              {label}
                            </a>
                          ))}
                        </div>
                      </details>
                    )}
                  </dd>
                </div>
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
                  <p className="font-bold">{user.suspension.suspended ? "Last suspended" : "Last reactivated"}</p>
                  <p className="text-ink-soft">{dhakaTime(user.suspension.at)} · Admin {user.suspension.actor_id.slice(0, 8)}</p>
                  {user.suspension.reason && <p className="mt-1 whitespace-pre-wrap">Reason: {user.suspension.reason}</p>}
                </div>
              )}
            </Card>

            <Card className="grid content-start gap-3">
              <h2 className="text-sm font-bold">Account actions</h2>
              {message && <Notice tone={message.tone}>{message.text}</Notice>}
              {!manage ? (
                <p className="text-sm text-ink-soft">You have view-only access.</p>
              ) : user.role === 'admin' ? (
                <p className="text-sm text-ink-soft">Admin accounts cannot be changed here. See the Staff roles page.</p>
              ) : (
                <>
                  {user.status === 'active' && <Button variant="danger" onClick={() => setPending('suspend')}>Suspend</Button>}
                  {user.status === 'suspended' && <Button onClick={() => setPending('unsuspend')}>Reactivate</Button>}
                  <Button variant="secondary" onClick={() => setPending(user.is_verified ? 'unverify' : 'verify')}>
                    {user.is_verified ? "Withdraw verification" : "Mark as verified"}
                  </Button>
                  {user.status !== 'closed' && !(user.phone ?? '').startsWith('deleted:') && (
                    <Button variant="danger" onClick={() => { setPhoneTyped(''); setPending('delete'); }}>Permanent delete</Button>
                  )}
                </>
              )}
              {user.role === 'a' && can('wallet.adjust') && (
                <>
                  <p className="text-xs text-ink-soft">পেমেন্ট রিকুয়েস্ট থাকলে নিচের চ্যাট থেকে অনুমোদন দিন। একই পেমেন্ট আবার Add money দিয়ে যোগ করবেন না।</p>
                  <WalletCredit userId={user.id} nickname={user.nickname} onDone={() => void load()} />
                </>
              )}
            </Card>
          </div>
          {user.role !== 'admin' && <UserSupportChat key={user.id} userId={user.id} allowTemporaryPayment={user.role === 'a'} />}
          <ReasonDialog
            reasons={pending === "delete" ? ["ব্যবহারকারীর অনুরোধ", "নীতি লঙ্ঘন", "ভুয়া/ডুপ্লিকেট অ্যাকাউন্ট"] : pending === "suspend" ? ["ব্যবহারের নীতি লঙ্ঘন", "অ্যাকাউন্টের নিরাপত্তা যাচাই"] : pending === "unsuspend" ? ["পর্যালোচনা সম্পন্ন", "সাময়িক নিষেধাজ্ঞা শেষ"] : pending === "verify" ? ["পরিচয় যাচাই করা হয়েছে"] : ["যাচাইয়ের তথ্য সংশোধন দরকার", "পরিচয়ের তথ্য মেলেনি"]}
            open={pending !== null}
            title={
              pending === 'delete' ? "Permanently delete this user?" :
              pending === 'suspend' ? "Suspend the account?" :
              pending === 'unsuspend' ? "Reactivate the account?" :
              pending === 'verify' ? "Mark as verified?" : "Withdraw verification?"
            }
            summary={
              pending === 'delete' ? (
                <div className="grid gap-2">
                  <p>{user.nickname}: ONNO KOTHAO PHERAR NEI. Naam, phone, photo muche jabe, login bondho hobe. Wallet/earning-er taka forfeit (no refund). Ledger ar report totals ager moto thakbe.</p>
                  <label className="text-xs font-semibold">Confirm korte user-er phone number likhun ({user.phone || '—'})
                    <input value={phoneTyped} onChange={(e) => setPhoneTyped(e.target.value)} inputMode="tel"
                      className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm" />
                  </label>
                </div>
              ) :
              pending === 'suspend'
                ? `${user.nickname}: calls, requests and presence stop (live rule).`
                : `${user.nickname} (${ROLE_NAMES[user.role]})`
            }
            danger={pending === 'suspend' || pending === 'delete'}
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
