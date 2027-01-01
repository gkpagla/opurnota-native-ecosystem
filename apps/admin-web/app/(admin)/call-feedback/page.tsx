'use client';

import { useEffect, useState } from 'react';
import { RequirePermission } from '@/src/components/AdminShell';
import { dhakaTime, ROLE_NAMES } from '@/src/lib/format';
import { getSupabase, isMissingFunction } from '@/src/lib/supabase';
import { Badge, Card, EmptyState, Field, Notice, PageHeader, Select } from '@/src/ui/primitives';
import { useKeptState } from '@/src/lib/nav';

/** Row of public.admin_call_feedback (live-sql/52_call_feedback.sql). Private: never shown to the other person, not part of any rating. */
interface FeedbackRow {
  created_at: string; kind: 'liked' | 'disliked'; dispatch_id: string;
  from_id: string; from_name: string | null; from_role: 'a' | 'b' | null;
  about_id: string; about_name: string | null; about_role: 'a' | 'b' | null;
}
const roleName = (r: string | null) => (r ? ROLE_NAMES[r as keyof typeof ROLE_NAMES] ?? r : '?');

export default function CallFeedbackPage() {
  return <RequirePermission permission="users.read"><CallFeedback /></RequirePermission>;
}

function CallFeedback() {
  const [kind, setKind] = useKeptState<'all' | 'liked' | 'disliked'>('kind', 'all');
  const [rows, setRows] = useState<FeedbackRow[] | null>(null);
  const [problem, setProblem] = useState<'missing' | 'failed' | null>(null);
  useEffect(() => {
    let alive = true;
    setRows(null);
    void getSupabase().rpc('admin_call_feedback', { p_kind: kind, p_limit: 500 }).then(({ data, error }) => {
      if (!alive) return;
      setProblem(isMissingFunction(error) ? 'missing' : error ? 'failed' : null);
      setRows(Array.isArray(data) ? (data as FeedbackRow[]) : []);
    });
    return () => { alive = false; };
  }, [kind]);
  return (
    <>
      <PageHeader
        title="Session feedback"
        description="What Guests and Listeners answered after a session (liked / did not like), newest first. Only admin sees this. It is not a star rating and does not change anyone's public rating."
      />
      {problem === 'missing' && <Notice tone="warn" title="Not set up yet">The session feedback functions are not in this database yet.</Notice>}
      {problem === 'failed' && <Notice tone="danger">Could not load the feedback.</Notice>}
      <Card>
        <Field label="Show">
          <Select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
            <option value="all">All</option>
            <option value="liked">Liked</option>
            <option value="disliked">Did not like</option>
          </Select>
        </Field>
        {rows === null ? (
          <p role="status" className="text-sm text-ink-soft">Loading…</p>
        ) : rows.length === 0 ? (
          <EmptyState>No feedback yet.</EmptyState>
        ) : (
          <>
            <ul className="mt-3 grid gap-2">
              {rows.map((r) => (
                <li key={`${r.dispatch_id}-${r.from_id}`} className="flex flex-wrap items-center gap-3 rounded-xl bg-surface-2 p-3 text-sm">
                  <Badge tone={r.kind === 'liked' ? 'ok' : 'danger'}>{r.kind === 'liked' ? 'Liked' : 'Did not like'}</Badge>
                  <span><b>{r.from_name ?? '?'}</b> ({roleName(r.from_role)}) → <b>{r.about_name ?? '?'}</b> ({roleName(r.about_role)})</span>
                  <span className="text-ink-soft">{dhakaTime(r.created_at)}</span>
                </li>
              ))}
            </ul>
            {rows.length >= 500 && <p className="mt-3 text-xs text-ink-soft">Showing the latest 500.</p>}
          </>
        )}
      </Card>
    </>
  );
}
