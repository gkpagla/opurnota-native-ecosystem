'use client';

import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { BadgeCheck, ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { RequirePermission } from '@/src/components/AdminShell';
import { ROLE_NAMES, taka } from '@/src/lib/format';
import { getSupabase } from '@/src/lib/supabase';
import { Button, Card, EmptyState, Input, PageHeader } from '@/src/ui/primitives';
import { useKeptState } from '@/src/lib/nav';

/** Row shape of the live public.admin_cash_users RPC. */
interface UserRow {
  id: string;
  nickname: string;
  role: 'a' | 'b' | 'admin';
  is_verified: boolean;
  balance: number | null;
  matching_count: number;
}


const PAGE_SIZE = 25; // fixed by the live RPC

export default function UsersPage() {
  return (
    <RequirePermission permission="users.read">
      <UsersList />
    </RequirePermission>
  );
}

function UsersList() {
  const [search, setSearch] = useKeptState('search', '');
  const [draft, setDraft] = useState(search);
  const [group, setGroup] = useKeptState('group', '');
  const [region, setRegion] = useKeptState('region', '');
  const [offset, setOffset] = useKeptState('offset', 0);
  const [rows, setRows] = useState<UserRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [counts, setCounts] = useState<{ all: number; a: number; b: number; admin: number; visitor: number } | null>(null);
  const [regionCounts, setRegionCounts] = useState<{ all: number; bd: number; out: number } | null>(null);
  const withRegion = (g: string, r: string) => (r && g !== 'visitor' ? `${g}|${r}` : g);

  useEffect(() => {
    let active = true;
    const count = (g: string) =>
      getSupabase()
        .rpc('admin_cash_users', { p_search: search, p_group: withRegion(g, region), p_offset: 0 })
        .then(({ data }) => (Array.isArray(data) ? Number((data as UserRow[])[0]?.matching_count ?? 0) : 0));
    void Promise.all([count(''), count('a'), count('b'), count('admin'), count('visitor')]).then(([all, a, b, admin, visitor]) => {
      if (active) setCounts({ all, a, b, admin, visitor });
    });
    return () => {
      active = false;
    };
  }, [search, region]);

  useEffect(() => {
    let active = true;
    const count = (r: string) =>
      getSupabase()
        .rpc('admin_cash_users', { p_search: search, p_group: withRegion(group, r), p_offset: 0 })
        .then(({ data }) => (Array.isArray(data) ? Number((data as UserRow[])[0]?.matching_count ?? 0) : 0));
    if (group === 'visitor') { setRegionCounts(null); return; }
    void Promise.all([count(''), count('bd'), count('out')]).then(([all, bd, out]) => {
      if (active) setRegionCounts({ all, bd, out });
    });
    return () => {
      active = false;
    };
  }, [search, group]);

  useEffect(() => {
    let active = true;
    setRows(null);
    void getSupabase()
      .rpc('admin_cash_users', { p_search: search, p_group: withRegion(group, region), p_offset: offset })
      .then(({ data, error }) => {
        if (!active) return;
        setFailed(Boolean(error));
        setRows(Array.isArray(data) ? (data as UserRow[]) : []);
      });
    return () => {
      active = false;
    };
  }, [search, group, region, offset]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setOffset(0);
    setSearch(draft.trim());
  }

  const total = rows?.[0]?.matching_count ?? 0;

  return (
    <>
      <PageHeader title="Users & Listeners" description="Live directory (admin_cash_users). Balances in taka, view only." />
      <Card className="p-0">
        <div className="flex flex-wrap items-end gap-3 border-b border-line bg-surface-2 p-4">
          <form onSubmit={submit} className="flex min-w-[16rem] flex-1 gap-2">
            <Input aria-label="Name or ID" placeholder="Search by name or ID" maxLength={100} value={draft} onChange={(e) => setDraft(e.target.value)} />
            <Button type="submit" aria-label="Khujun"><Search size={16} /></Button>
          </form>
          <div role="group" aria-label="Group" className="flex flex-wrap gap-2">
            {([['', 'All', counts?.all], ['a', 'Guest', counts?.a], ['b', 'Listener', counts?.b], ['admin', 'Admin', counts?.admin], ['visitor', 'অতিথি', counts?.visitor]] as const).map(([value, label, n]) => (
              <button key={value} type="button" aria-pressed={group === value} onClick={() => { setGroup(value); setOffset(0); }}
                className={`rounded-xl border px-4 py-2 text-sm font-semibold ${group === value ? 'border-primary bg-primary/10 text-primary-ink' : 'border-line text-ink-soft'}`}>
                {label}{n === undefined ? '' : ` (${n})`}
              </button>
            ))}
          </div>
          {group !== 'visitor' && (
            <div role="group" aria-label="Desh" className="flex flex-wrap gap-2">
              {([['', 'সব', regionCounts?.all], ['bd', 'বাংলাদেশ', regionCounts?.bd], ['out', 'বিদেশ', regionCounts?.out]] as const).map(([value, label, n]) => (
                <button key={value} type="button" aria-pressed={region === value} onClick={() => { setRegion(value); setOffset(0); }}
                  className={`rounded-xl border px-4 py-2 text-sm font-semibold ${region === value ? 'border-primary bg-primary/10 text-primary-ink' : 'border-line text-ink-soft'}`}>
                  {label}{n === undefined ? '' : ` (${n})`}
                </button>
              ))}
            </div>
          )}
        </div>
        {rows === null ? (
          <p role="status" className="p-5 text-sm text-ink-soft">Loading…</p>
        ) : failed ? (
          <p role="alert" className="p-5 text-sm text-danger-ink">Could not load the user list.</p>
        ) : rows.length === 0 ? (
          <div className="p-5"><EmptyState>No users found.</EmptyState></div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[24rem] text-left text-sm">
              <thead className="bg-surface-2 text-xs text-ink-soft">
                <tr><th scope="col" className="px-4 py-3">Users</th><th scope="col" className="px-4 py-3">Team</th><th scope="col" className="px-4 py-3 text-right">Balance</th></tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((user) => (
                  <tr key={user.id} className="hover:bg-surface-2">
                    <td className="px-4 py-3">
                      <Link href={`/users/${user.id}`} className="flex items-center gap-3 font-semibold text-ink focus-visible:underline">
                        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary-ink" aria-hidden>
                          {user.nickname.slice(0, 1).toUpperCase()}
                        </span>
                        <span className="min-w-0">{user.nickname}
                          {user.is_verified && <BadgeCheck size={15} className="ml-1 inline text-primary-ink" aria-label="Verified" />}
                          <span className="block text-xs font-normal text-ink-soft">{user.id.slice(0, 8)}</span>
                        </span>
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-ink-soft">{group === 'visitor' ? 'অতিথি' : ROLE_NAMES[user.role]}</td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums text-ink">{user.balance === null ? '—' : taka(user.balance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {(offset > 0 || total > offset + PAGE_SIZE) && (
          <div className="flex items-center justify-between border-t border-line p-3 text-sm">
            <Button variant="secondary" aria-label="Ager page" disabled={offset === 0} onClick={() => setOffset(offset - PAGE_SIZE)}><ChevronLeft size={16} /></Button>
            <span>Page {offset / PAGE_SIZE + 1} · Mot {total}</span>
            <Button variant="secondary" aria-label="Porer page" disabled={offset + PAGE_SIZE >= total} onClick={() => setOffset(offset + PAGE_SIZE)}><ChevronRight size={16} /></Button>
          </div>
        )}
      </Card>
    </>
  );
}

