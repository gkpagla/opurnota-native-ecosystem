'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft } from 'lucide-react';
import { whatsappNumber } from '@/src/lib/whatsapp';
import { RequirePermission } from '@/src/components/AdminShell';
import { ScreenShareCard } from '@/src/components/ScreenShareCard';
import { UserSupportChat } from '@/src/components/UserSupportChat';
import { CallChatHistory } from '@/src/components/CallChatHistory';
import { SeparateUsers } from '@/src/components/SeparateUsers';
import { ListenerMoneySummary, ListenerMoneyHistory, type MoneyCard } from '@/src/components/ListenerMoney';
import { UserBlocks } from '@/src/components/UserBlocks';
import { ListenerCallSwitches } from '@/src/components/ListenerCallSwitches';
import { WalletCredit, WalletDebit } from '@/src/components/WalletCredit';
import { useAdminSession } from '@/src/lib/admin-session';
import { dhakaTime, ROLE_NAMES, taka } from '@/src/lib/format';
import { getSupabase } from '@/src/lib/supabase';
import { Badge, Button, Card, Notice, PageHeader } from '@/src/ui/primitives';
import { ReasonDialog } from '@/src/ui/ReasonDialog';
import { BackLink } from '@/src/lib/nav';

/** Shape of the live public.admin_user_profile(p_user) jsonb. */
interface ClientUsage {
  client: 'web' | 'app';
  platform: string;
  app_version: string | null;
  last_used_at: string;
}

function UserClientUsage({ userId }: { userId: string }) {
  const [usage, setUsage] = useState<ClientUsage[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const { data, error } = await getSupabase().rpc('admin_user_client_usage', { p_user: userId });
        if (!active) return;
        if (error || !Array.isArray(data)) setFailed(true);
        else setUsage(data as ClientUsage[]);
      } catch {
        if (active) setFailed(true);
      }
    };
    void load();
    return () => { active = false; };
  }, [userId]);

  return (
    <dl className="mt-4 grid gap-3 border-t border-line pt-4 text-sm">
      {(['web', 'app'] as const).map(client => {
        const row = usage?.find(item => item.client === client);
        return (
          <div key={client}>
            <dt className="font-semibold">{client === 'web' ? 'ওয়েব' : 'অ্যাপ'}</dt>
            <dd className="text-ink-soft">
              {row ? <>{client === 'app' && `${row.platform === 'android' ? 'Android' : 'iOS'} · ${row.app_version ? `v${row.app_version}` : 'ভার্সন অজানা'} · `}শেষ ব্যবহার {dhakaTime(row.last_used_at)}</>
                : failed ? 'তথ্য লোড হয়নি' : usage ? 'ব্যবহারের তথ্য নেই' : 'লোড হচ্ছে…'}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

interface UserProfile {
  id: string;
  nickname: string;
  role: 'a' | 'b' | 'admin';
  is_verified: boolean;
  avatar_url: string | null;
  language: string | null;
  registered_at: string;
  age_years?: number | null;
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

type PendingAction = 'suspend' | 'unsuspend' | 'verify' | 'unverify';

export default function UserDetailPage() {
  return (
    <RequirePermission permission="users.read">
      <UserDetail />
    </RequirePermission>
  );
}

function ListenerLocation({ userId }: { userId: string }) {
  const [loc, setLoc] = useState<{ latitude: number; longitude: number; shared_at: string } | null | undefined>(undefined);
  useEffect(() => {
    void getSupabase().from('listener_work_location').select('latitude,longitude,shared_at').eq('user_id', userId).maybeSingle()
      .then(({ data }) => setLoc((data as { latitude: number; longitude: number; shared_at: string } | null) ?? null));
  }, [userId]);
  return (
    <Card className="mt-4">
      <h2 className="text-sm font-bold">Approx. location (about 1 km)</h2>
      {loc === undefined ? <p className="mt-1 text-sm text-ink-soft">Loading…</p> : loc === null ? (
        <p className="mt-1 text-sm text-ink-soft">Not shared yet.</p>
      ) : (
        <p className="mt-1 text-sm">
          {loc.latitude}, {loc.longitude} · {dhakaTime(loc.shared_at)} ·{' '}
          <a className="font-semibold text-primary-ink underline" target="_blank" rel="noreferrer"
            href={`https://www.openstreetmap.org/?mlat=${loc.latitude}&mlon=${loc.longitude}#map=13/${loc.latitude}/${loc.longitude}`}>Map</a>
        </p>
      )}
    </Card>
  );
}

function UserDetail() {
  const [fromCheckpoint, setFromCheckpoint] = useState(false);
  useEffect(() => { setFromCheckpoint(new URLSearchParams(window.location.search).get('from') === 'checkpoint'); }, []);
  const { id } = useParams<{ id: string }>();
  const { can } = useAdminSession();
  const [user, setUser] = useState<UserProfile | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [busy, setBusy] = useState(false);
  const [moneyCard, setMoneyCard] = useState<MoneyCard | null>(null);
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
      <BackLink fallback={fromCheckpoint ? '/checkpoint' : '/users'} className="mb-4 inline-flex items-center gap-1 text-sm font-semibold text-primary-ink">
        <ChevronLeft size={16} /> {fromCheckpoint ? 'চেক পয়েন্ট' : 'User list'}
      </BackLink>
      {user === undefined ? (
        <p role="status" className="text-sm text-ink-soft">Loading…</p>
      ) : failed || !user ? (
        <Notice tone="danger">Could not load the profile or the user does not exist.</Notice>
      ) : moneyCard ? (
        <ListenerMoneyHistory userId={user.id} card={moneyCard} onBack={() => setMoneyCard(null)} />
      ) : (
        <>
          {user.role === 'b' ? (
            <div className="mb-4 grid gap-3">
              <ListenerMoneySummary userId={user.id} nickname={user.nickname} phone={user.phone}
                active={user.status === 'active' ? 'সক্রিয়' : STATUS[user.status].label} verified={user.is_verified} joined={user.registered_at} onOpen={setMoneyCard} />
              {whatsappNumber(user.phone) && (
                <div className="grid grid-cols-2 gap-2">
                  <a className="rounded-xl bg-green-100 py-2 text-center text-sm font-semibold text-green-800" target="_blank" rel="noopener noreferrer" href={`https://wa.me/${whatsappNumber(user.phone)}`}>WhatsApp</a>
                  {manage && user.status === 'active' && <Button variant="danger" onClick={() => setPending('suspend')}>স্থগিত করুন</Button>}
                </div>
              )}
            </div>
          ) : (
          <>
          <PageHeader
            title={user.nickname}
            description={user.id}
            actions={<Badge tone={STATUS[user.status].tone}>{STATUS[user.status].label}</Badge>}
          />
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
            <Card>
              <UserClientUsage key={user.id} userId={user.id} />
              <dl className="grid gap-4 text-sm sm:grid-cols-2">
                {[
                  ['Group', ROLE_NAMES[user.role]],
                  ['Verified', user.is_verified ? 'Haan' : 'Na'],
                  ['বয়স', user.age_years == null ? 'তথ্য নেই' : `${user.age_years.toLocaleString('bn-BD')} বছর`],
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
          </div>
          </>
          )}
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
            <Card className="grid content-start gap-3">
              <h2 className="text-sm font-bold">Account actions</h2>
              {message && <Notice tone={message.tone}>{message.text}</Notice>}
              {!manage ? (
                <p className="text-sm text-ink-soft">You have view-only access.</p>
              ) : user.role === 'admin' ? (
                <p className="text-sm text-ink-soft">Admin accounts cannot be changed here. See the Staff roles page.</p>
              ) : (
                <>
                  {user.status === 'active' && user.role !== 'b' && <Button variant="danger" onClick={() => setPending('suspend')}>Suspend</Button>}
                  {user.status === 'suspended' && <Button onClick={() => setPending('unsuspend')}>Reactivate</Button>}
                  <Button variant="secondary" onClick={() => setPending(user.is_verified ? 'unverify' : 'verify')}>
                    {user.is_verified ? "Withdraw verification" : "Mark as verified"}
                  </Button>
                  <p className="text-xs text-ink-soft">Permanent close remains in the live admin.</p>
                </>
              )}
              {user.role === 'a' && can('wallet.adjust') && (
                <>
                  <p className="text-xs text-ink-soft">পেমেন্ট রিকুয়েস্ট থাকলে নিচের চ্যাট থেকে অনুমোদন দিন। একই পেমেন্ট আবার Add money দিয়ে যোগ করবেন না।</p>
                  <WalletCredit userId={user.id} nickname={user.nickname} onDone={() => void load()} />
                </>
              )}
              {user.role !== 'admin' && can('wallet.adjust') && (
                <WalletDebit userId={user.id} nickname={user.nickname} onDone={() => void load()} />
              )}
            </Card>
          </div>
          {user.role !== 'admin' && can('users.manage') && <SeparateUsers key={'sep' + user.id} userId={user.id} nickname={user.nickname} />}
          {user.role === 'b' && can('users.manage') && <ListenerCallSwitches key={'lcs' + user.id} userId={user.id} />}
          {user.role !== 'admin' && can('users.manage') && <UserBlocks key={'blk' + user.id} userId={user.id} />}
          {user.role !== 'admin' && can('support.manage') && <CallChatHistory key={'cch' + user.id} userId={user.id} />}
          {user.role !== 'admin' && <ListenerLocation key={'loc' + user.id} userId={user.id} />}
          {user.role !== 'admin' && can('support.manage') && <ScreenShareCard key={'call' + user.id} userId={user.id} kind="call" />}
          {user.role !== 'admin' && can('support.manage') && <ScreenShareCard key={'ss' + user.id} userId={user.id} />}
          {user.role !== 'admin' && <UserSupportChat key={'chat' + user.id} userId={user.id} allowTemporaryPayment={user.role === 'a'} />}
          <ReasonDialog
            reasons={pending === "suspend" ? ["ব্যবহারের নীতি লঙ্ঘন", "অ্যাকাউন্টের নিরাপত্তা যাচাই"] : pending === "unsuspend" ? ["পর্যালোচনা সম্পন্ন", "সাময়িক নিষেধাজ্ঞা শেষ"] : pending === "verify" ? ["পরিচয় যাচাই করা হয়েছে"] : ["যাচাইয়ের তথ্য সংশোধন দরকার", "পরিচয়ের তথ্য মেলেনি"]}
            open={pending !== null}
            title={
              pending === 'suspend' ? "Suspend the account?" :
              pending === 'unsuspend' ? "Reactivate the account?" :
              pending === 'verify' ? "Mark as verified?" : "Withdraw verification?"
            }
            summary={
              pending === 'suspend'
                ? `${user.nickname}: sessions, requests and presence stop (live rule).`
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
