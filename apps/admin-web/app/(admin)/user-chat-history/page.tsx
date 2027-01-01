'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { RequirePermission } from '@/src/components/AdminShell';
import { getSupabase } from '@/src/lib/supabase';
import { dhakaTime } from '@/src/lib/format';
import { Button, Card, Input, PageHeader } from '@/src/ui/primitives';
import { BackLink } from '@/src/lib/nav';

interface Person {
  id: string;
  nickname: string;
  role: string;
  avatar_url: string | null;
}

interface Message extends Person {
  peer: string;
  guest: string;
  listener: string;
  guest_name: string;
  listener_name: string;
  sender_id: string;
  source: 'chat' | 'call';
  created_at: string;
  total: number;
  body: string;
}

interface HistoryResult {
  page?: number;
  name?: string;
  peer?: string;
  items: (Person | Message)[];
}

const path = '/user-chat-history';
const size = 50;

export default function HistoryPage() {
  return (
    <RequirePermission permission="users.manage">
      <Suspense fallback={<p>Loading…</p>}><History /></Suspense>
    </RequirePermission>
  );
}

function History() {
  const params = useSearchParams();
  return <HistoryView key={params.toString()} query={params.toString()} />;
}

function Highlight({ body, term }: { body: string; term: string }) {
  if (!term) return <>{body}</>;
  const offset = body.toLowerCase().indexOf(term.toLowerCase());
  if (offset < 0) return <>{body}</>;
  return <>{body.slice(0, offset)}<mark className="bg-yellow-200 text-black">{body.slice(offset, offset + term.length)}</mark>{body.slice(offset + term.length)}</>;
}

function HistoryView({ query }: { query: string }) {
  const params = new URLSearchParams(query);
  const user = params.get('user');
  const peer = user && params.get('peer');
  const term = (params.get('term') ?? '').trim();
  const anchor = params.get('anchor');
  const search = params.get('q') ?? '';
  const role = params.get('role') ?? '';
  const pageKey = peer ? 'messages' : user ? 'contacts' : 'page';
  const page = Math.max(0, parseInt(params.get(pageKey) ?? '0', 10) || 0);
  const [data, setData] = useState<HistoryResult | null>(null);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);

  function href(changes: Record<string, string>) {
    const next = new URLSearchParams(query);
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    return path + '?' + next.toString();
  }

  useEffect(() => {
    let active = true;
    setError(false);
    async function fetchHistory() {
      const result = await getSupabase().rpc('admin_user_chat_history', {
        p_user: user, p_peer: peer, p_search: search.trim(), p_role: role, p_offset: page * size,
        p_term: user ? '' : term, p_anchor: anchor,
      });
      if (!active) return;
      if (result.error || !Array.isArray(result.data?.items)) setError(true);
      else setData(result.data as HistoryResult);
    }
    void fetchHistory().catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [user, peer, search, role, page, retry, term, anchor]);

  useEffect(() => {
    if (data && anchor) document.getElementById('message-' + anchor)?.scrollIntoView({ block: 'center' });
  }, [data, anchor]);

  const currentPage = data?.page ?? page;
  const rows = data?.items.slice(0, size) ?? [];
  if (peer) rows.reverse();
  const back = peer ? href({ peer: '', messages: '', anchor: '' }) : href({ user: '', contacts: '' });
  const control = 'rounded-xl border border-line bg-surface px-3 py-2 text-sm font-semibold';

  return (
    <div className="grid min-w-0 gap-4">
      {user && <BackLink className="text-sm font-semibold text-primary" fallback={back}>
        ← {peer ? 'Conversations' : 'All users'}
      </BackLink>}
      <PageHeader title={user && data ? [data.name, data.peer].filter(Boolean).join(' · ') : 'User Chat History'}
        description={peer ? 'Read-only · Bangladesh time' : user ? 'Conversations' : 'Guests and listeners'} />
      {!user && <form action={path} method="get" className="flex gap-2">
        <Input name="term" defaultValue={term} required aria-label="Search messages" placeholder="Search messages" />
        <Button type="submit">Search chats</Button>
      </form>}
      {!user && !term && (
        <form action={path} method="get" className="flex flex-wrap gap-2">
          <div className="min-w-0 flex-1">
            <Input name="q" defaultValue={search} aria-label="Name or ID" placeholder="Name or ID" />
          </div>
          <select name="role" aria-label="Role" defaultValue={role} className={control}>
            <option value="">All</option><option value="a">Guest</option><option value="b">Listener</option>
          </select>
          <Button type="submit">Search</Button>
        </form>
      )}
      {error ? <div role="alert">Could not load history. <Button onClick={() => setRetry(retry + 1)}>Retry</Button></div>
        : !data ? <p role="status">Loading…</p>
        : !rows.length ? <Card>{user ? 'No saved messages' : term ? 'No matching conversations' : 'No matching users'}</Card>
        : <div className={peer ? 'grid gap-3' : 'grid gap-3 md:grid-cols-2'}>
          {rows.map(row => {
            if (!user && term && 'body' in row) {
              return <Link key={row.source + row.id} href={href({ user: row.guest, peer: row.listener, anchor: row.id, page: '' })}>
                <Card>
                  <b>{row.guest_name} · {row.listener_name}</b>
                  <p className="whitespace-pre-wrap break-words"><Highlight body={row.body} term={term} /></p>
                  <small>{dhakaTime(row.created_at)} · {row.total} matches</small>
                </Card>
              </Link>;
            }
            if (peer && 'sender_id' in row) {
              const own = row.sender_id === user;
              return (
                <article id={'message-' + row.id} key={row.source + row.id} className={own
                  ? 'max-w-[85%] justify-self-end rounded-2xl bg-primary p-3 text-on-primary'
                  : 'max-w-[85%] justify-self-start rounded-2xl border border-line bg-surface p-3'}>
                  <b className="text-sm">{own ? data.name : data.peer}</b>
                  <p className="whitespace-pre-wrap break-words"><Highlight body={row.body} term={term} /></p>
                  <small>{row.source === 'call' && 'In-call · '}{dhakaTime(row.created_at)}</small>
                </article>
              );
            }
            const id = 'peer' in row ? row.peer : row.id;
            return (
              <Link key={id} href={user ? href({ peer: id }) : href({ user: id })} className="min-w-0">
                <Card className="flex h-full items-center gap-3 hover:border-primary">
                  {row.avatar_url?.startsWith('https://')
                    ? <img src={row.avatar_url} alt="" referrerPolicy="no-referrer" className="h-12 w-12 rounded-full object-cover" />
                    : <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-primary text-on-primary">{row.nickname?.[0] || '?'}</span>}
                  <div className="min-w-0">
                    <p className="truncate font-bold">{row.nickname || id}</p>
                    <p className="text-sm text-ink-soft">{row.role === 'a' ? 'Guest' : 'Listener'}</p>
                    {'body' in row ? <>
                      <p className="truncate">{row.body}</p>
                      <small>{row.total} messages · {dhakaTime(row.created_at)}</small>
                    </> : <small className="break-all text-ink-soft">{id}</small>}
                  </div>
                </Card>
              </Link>
            );
          })}
        </div>}
      {data && <nav className="flex justify-between gap-2" aria-label="History pages">
        {currentPage > 0 && <Link className={control} href={href({ [pageKey]: String(currentPage - 1), anchor: '' })}>{peer ? 'Newer messages' : 'Previous'}</Link>}
        {data.items.length > size && <Link className={control} href={href({ [pageKey]: String(currentPage + 1), anchor: '' })}>{peer ? 'Older messages' : 'Next'}</Link>}
      </nav>}
    </div>
  );
}
