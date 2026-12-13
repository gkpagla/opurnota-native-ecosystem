'use client';

import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { BadgeCheck, ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { RequirePermission } from '@/src/components/AdminShell';
import { ROLE_NAMES, taka } from '@/src/lib/format';
import { getSupabase } from '@/src/lib/supabase';
import { Button, Card, EmptyState, Input, PageHeader, Select } from '@/src/ui/primitives';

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
  const [draft, setDraft] = useState('');
  const [search, setSearch] = useState('');
  const [group, setGroup] = useState('');
  const [offset, setOffset] = useState(0);
  const [rows, setRows] = useState<UserRow[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setRows(null);
    void getSupabase()
      .rpc('admin_cash_users', { p_search: search, p_group: group, p_offset: offset })
      .then(({ data, error }) => {
        if (!active) return;
        setFailed(Boolean(error));
        setRows(Array.isArray(data) ? (data as UserRow[]) : []);
      });
    return () => {
      active = false;
    };
  }, [search, group, offset]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setOffset(0);
    setSearch(draft.trim());
  }

  const total = rows?.[0]?.matching_count ?? 0;

  return (
    <>
      <PageHeader title="Users & Listeners" description="Live directory (admin_cash_users). Balance taka-y, shudhu dekhar jonno." />
      <Card className="p-0">
        <div className="flex flex-wrap gap-3 border-b border-line p-4">
          <form onSubmit={submit} className="flex min-w-[16rem] flex-1 gap-2">
            <Input aria-label="Nam ba ID" placeholder="Nam ba ID diye khujun" maxLength={100} value={draft} onChange={(e) => setDraft(e.target.value)} />
            <Button type="submit" aria-label="Khujun"><Search size={16} /></Button>
          </form>
          <Select aria-label="Group" className="w-auto" value={group} onChange={(e) => { setGroup(e.target.value); setOffset(0); }}>
            <option value="">Shob group</option>
            <option value="a">Guest</option>
            <option value="b">Listener</option>
            <option value="admin">Admin</option>
          </Select>
        </div>
        {rows === null ? (
          <p role="status" className="p-5 text-sm text-ink-soft">Load hocche…</p>
        ) : failed ? (
          <p role="alert" className="p-5 text-sm text-danger-ink">User list load kora jayni.</p>
        ) : rows.length === 0 ? (
          <div className="p-5"><EmptyState>Kono user paoa jayni.</EmptyState></div>
        ) : (
          <ul className="divide-y divide-line">
            {rows.map((user) => (
              <li key={user.id}>
                <Link href={`/users/${user.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-surface-2">
                  <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-sm font-bold text-primary-ink">
                    {user.nickname.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 truncate text-sm font-semibold">
                      {user.nickname}
                      {user.is_verified && <BadgeCheck size={15} className="text-primary-ink" aria-label="Verified" />}
                    </span>
                    <span className="text-xs text-ink-soft">{ROLE_NAMES[user.role]} · {user.id.slice(0, 8)}</span>
                  </span>
                  <span className="text-sm font-semibold tabular-nums">{user.balance === null ? '—' : taka(user.balance)}</span>
                </Link>
              </li>
            ))}
          </ul>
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
