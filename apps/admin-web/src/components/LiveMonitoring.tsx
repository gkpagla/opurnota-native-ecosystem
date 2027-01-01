'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useAdminSession } from '@/src/lib/admin-session';
import { useLiveMonitoring, elapsed } from '@/src/lib/live-monitoring';
import { dhakaTime } from '@/src/lib/format';
import { Card, PageHeader } from '@/src/ui/primitives';
import { SessionStatCards } from '@/src/components/SessionStats';
import { BackLink } from '../lib/nav';

function LiveLabel() {
  return <span className="inline-flex items-center gap-2 rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold text-primary-ink"><span className="size-2 rounded-full bg-emerald-500" />Live</span>;
}

export function LiveMonitoringCard() {
  const { can } = useAdminSession();
  const allowed = can('users.read');
  const { data, error } = useLiveMonitoring(allowed);
  if (!allowed) return null;
  return (
    <Card>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-lg font-bold">Live Monitoring</h2>
        <LiveLabel />
      </div>
      {error && <p role="alert" className="mb-3 text-sm text-danger-ink">Live data unavailable.</p>}
      <div className="grid grid-cols-2 gap-3">
        {[
          { label: 'Live Users', count: data?.users.length, href: '/live/users', link: 'View Users' },
          { label: 'Live Sessions', count: data?.sessions.length, href: '/live/sessions', link: 'View Sessions' },
        ].map(item => (
          <div key={item.href} className="min-w-0 rounded-2xl border border-line bg-surface-2 p-3 sm:p-5">
            <h3 className="text-sm font-semibold text-ink-soft">{item.label}</h3>
            <p className="my-2 text-3xl font-bold tabular-nums text-ink">{item.count ?? '—'}</p>
            <Link href={item.href} className="text-sm font-semibold text-primary-ink underline-offset-4 hover:underline">{item.link} →</Link>
          </div>
        ))}
      </div>
      <SessionStatCards />
      {can('notices.manage') && (
        <Link href="/live/message" className="mt-4 block rounded-2xl border border-line bg-surface-2 p-3 font-semibold text-primary-ink">
          লাইভ মেসেজ পাঠান →
        </Link>
      )}
    </Card>
  );
}

export function LiveMonitoringDetails({ kind }: { kind: 'users' | 'sessions' }) {
  const { can } = useAdminSession();
  const { data, error, now } = useLiveMonitoring(can('users.read'));
  const [role, setRole] = useState<'all' | 'a' | 'b'>('all');
  const all = data?.users ?? [];
  const counts = { all: all.length, a: all.filter(u => u.role === 'a').length, b: all.filter(u => u.role === 'b').length };
  const users = all.filter(user => role === 'all' || user.role === role);
  return (
    <>
      <PageHeader title={kind === 'users' ? 'Live Users' : 'Live Sessions'} description="Current activity · updates every 10 seconds" />
      <div className="flex items-center justify-between">
        <BackLink fallback="/" className="text-sm font-semibold text-primary-ink">← Dashboard</BackLink>
        <LiveLabel />
      </div>
      {kind === 'users' && can('notices.manage') && (
        <Card>
          <h3 className="text-lg font-bold">লাইভ মেসেজ পাঠান</h3>
          <p className="my-2 text-sm text-ink-soft">Live Guest, Live Listener বা Live সবাইকে ইনবক্সে মেসেজ।</p>
          <Link href="/live/message" className="font-bold text-primary-ink underline">Open page →</Link>
        </Card>
      )}
      <Card>
        {kind === 'users' && (
          <div role="group" aria-label="Filter live users" className="mb-4 flex flex-wrap gap-2">
            {([['all', 'All'], ['a', 'Guest'], ['b', 'Listener']] as const).map(([value, label]) => (
              <button key={value} type="button" aria-pressed={role === value} onClick={() => setRole(value)}
                className={`rounded-xl border px-4 py-2 text-sm font-semibold ${role === value ? 'border-primary bg-primary/10 text-primary-ink' : 'border-line text-ink-soft'}`}>
                {label}{data ? ` (${counts[value]})` : ''}
              </button>
            ))}
          </div>
        )}
        {error ? <p role="alert" className="text-danger-ink">Could not load live data. Retrying automatically.</p>
          : !data ? <p role="status">Loading…</p>
          : kind === 'users' ? (
            users.length === 0 ? <p className="text-ink-soft">No matching users online.</p> :
            <ul className="divide-y divide-line">
              {users.map(user => (
                <li key={user.id} className="flex items-center justify-between gap-3 py-3">
                  <div><p className="font-semibold">{user.nickname}</p><p className="text-sm text-ink-soft">{user.role === 'a' ? 'Guest' : 'Listener'}</p></div>
                  <Link href={`/users/${user.id}`} className="text-sm font-semibold text-primary-ink">Profile →</Link>
                </li>
              ))}
            </ul>
          ) : (
            data.sessions.length === 0 ? <p className="text-ink-soft">No active sessions.</p> :
            <ul className="divide-y divide-line">
              {data.sessions.map(session => (
                <li key={session.id} className="space-y-2 py-4">
                  <p className="font-semibold">
                    <Link className="text-primary-ink" href={`/users/${session.guest_id}`}>{session.guest_name}</Link>
                    {' · '}
                    <Link className="text-primary-ink" href={`/users/${session.listener_id}`}>{session.listener_name}</Link>
                  </p>
                  <p className="text-sm text-ink-soft">{session.media} · Started {dhakaTime(session.started_at)}</p>
                  <p className="font-mono text-lg font-semibold tabular-nums text-primary-ink">{elapsed(session.started_at, now)}</p>
                </li>
              ))}
            </ul>
          )}
      </Card>
    </>
  );
}
