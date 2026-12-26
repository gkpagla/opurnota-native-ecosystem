'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import {
  REPORT_CATEGORY_LABELS, REVIEW_SIGNAL_LABELS, isReportCategory, type ReviewSignal,
} from '@opurnota/shared-core';
import { RequirePermission } from '@/src/components/AdminShell';
import { useAdminSession } from '@/src/lib/admin-session';
import { dhakaTime, ROLE_NAMES } from '@/src/lib/format';
import { getSupabase, isMissingFunction } from '@/src/lib/supabase';
import { Badge, Button, Card, cx, EmptyState, Field, Input, Notice, PageHeader, Select } from '@/src/ui/primitives';
import { ReasonDialog } from '@/src/ui/ReasonDialog';

/** Row of public.admin_safety_reports (supabase/sandbox/migrations/20261215000000_safety_rating_report_block.sql). */
interface ReportRow {
  report_id: string;
  created_at: string;
  category: string;
  details: string | null;
  live_reason: string;
  reporter_id: string;
  reporter_name: string | null;
  reporter_role: 'a' | 'b' | null;
  reported_id: string;
  reported_name: string | null;
  reported_role: 'a' | 'b' | null;
  session_kind: 'instant' | 'booking' | null;
  session_id: string | null;
  also_blocked: boolean;
  reports_against_30d: number;
  review_status: ReviewStatus;
  review_note: string | null;
  reviewed_at: string | null;
}

interface QueueRow {
  user_id: string;
  nickname: string;
  role: 'a' | 'b' | 'admin';
  reports: number;
  low_ratings: number;
  late: number;
  no_show: number;
  early_end: number;
  average_rating: number | null;
  total_ratings: number;
  flagged_signals: ReviewSignal[];
  last_signal_at: string;
  cleared_at: string | null;
}

interface ThresholdRow {
  signal: ReviewSignal;
  min_count: number;
  window_days: number;
  updated_at: string;
}

type ReviewStatus = 'open' | 'reviewing' | 'actioned' | 'dismissed';
type ReportAction = 'chat_suspend' | 'ban' | 'separate';
const ACTION_TITLE: Record<ReportAction, string> = {
  chat_suspend: 'Suspend chat for 7 days', ban: 'Close the full account', separate: 'Stop calls and messages between the two',
};
const ACTION_NOTE: Record<ReportAction, string> = {
  chat_suspend: 'The reported person’s chat is stopped for 7 days. Both get an inbox message.',
  ban: 'The reported person cannot log in (the message shows on the login screen). Both get an inbox message.',
  separate: 'The two can no longer call or message each other. Both get an inbox message.',
};
type Tab = 'reports' | 'review' | 'feedback' | 'thresholds';

const STATUS_LABEL: Record<ReviewStatus, string> = {
  open: "New", reviewing: "Viewing", actioned: "Action taken", dismissed: "Cancelled (no reason)",
};
const STATUS_TONE: Record<ReviewStatus, 'danger' | 'warn' | 'ok' | 'neutral'> = {
  open: 'danger', reviewing: 'warn', actioned: 'ok', dismissed: 'neutral',
};
const categoryLabel = (c: string) => (isReportCategory(c) ? REPORT_CATEGORY_LABELS[c].en : c);
const roleName = (r: string | null) => (r ? ROLE_NAMES[r as keyof typeof ROLE_NAMES] ?? r : '?');

export default function SafetyPage() {
  return (
    <RequirePermission permission="users.read">
      <Safety />
    </RequirePermission>
  );
}

function Safety() {
  const [tab, setTab] = useState<Tab>('reports');
  const [missing, setMissing] = useState(false);
  const tabs: [Tab, string][] = [['reports', "Report list"], ['review', "Review list"], ['feedback', 'Call feedback'], ['thresholds', 'Thresholds']];
  return (
    <>
      <PageHeader
        title="Reports and safety"
        description="View Guest and Listener reports, blocks, ratings, late and no-show data. Decision reasons are kept in the audit log. To suspend or ban, go to the Users page."
      />
      {missing && (
        <Notice tone="warn" title="The Safety migration is not applied yet">
          The admin_safety_* functions do not exist in this database. Apply supabase/sandbox/migrations/20261215000000_safety_rating_report_block.sql in the sandbox (not in production without GK’s OK).
        </Notice>
      )}
      <div className="my-4 inline-flex rounded-xl border border-line bg-surface p-1">
        {tabs.map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={tab === key}
            onClick={() => setTab(key)}
            className={cx('rounded-lg px-4 py-2 text-sm font-semibold', tab === key ? 'bg-primary text-on-primary' : 'text-ink-soft')}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === 'reports' && <Reports onMissing={() => setMissing(true)} />}
      {tab === 'review' && <ReviewQueue onMissing={() => setMissing(true)} />}
      {tab === 'feedback' && <CallFeedback onMissing={() => setMissing(true)} />}
      {tab === 'thresholds' && <Thresholds onMissing={() => setMissing(true)} />}
    </>
  );
}

function useLoad<T>(rpc: string, args: Record<string, unknown>, onMissing: () => void) {
  const [rows, setRows] = useState<T[] | null>(null);
  const [failed, setFailed] = useState(false);
  const key = JSON.stringify(args);
  const load = useCallback(async () => {
    setRows(null);
    const { data, error } = await getSupabase().rpc(rpc, JSON.parse(key) as Record<string, unknown>);
    if (isMissingFunction(error)) onMissing();
    setFailed(Boolean(error));
    setRows(Array.isArray(data) ? (data as T[]) : []);
  }, [rpc, key, onMissing]);
  useEffect(() => {
    void load();
  }, [load]);
  return { rows, failed, reload: load };
}

function Reports({ onMissing }: { onMissing: () => void }) {
  const { can } = useAdminSession();
  const [status, setStatus] = useState<ReviewStatus | 'all'>('open');
  const { rows, failed, reload } = useLoad<ReportRow>('admin_safety_reports', { p_status: status, p_limit: 200 }, onMissing);
  const [deciding, setDeciding] = useState<{ row: ReportRow; to: Exclude<ReviewStatus, 'open'> } | null>(null);
  const [acting, setActing] = useState<{ row: ReportRow; action: ReportAction; target?: string; who?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function decide(reason: string) {
    if (!deciding) return;
    setBusy(true);
    setError('');
    const { error: rpcError } = await getSupabase().rpc('admin_safety_review_report', {
      p_report: deciding.row.report_id, p_status: deciding.to, p_reason: reason,
    });
    setBusy(false);
    if (rpcError) {
      setError("Could not save. Try again.");
      return;
    }
    setDeciding(null);
    await reload();
  }

  async function act(reason: string) {
    if (!acting) return;
    setBusy(true);
    setError('');
    const { error: rpcError } = await getSupabase().rpc('admin_report_action', {
      p_report: acting.row.report_id, p_action: acting.action, p_reason: reason, p_target: acting.target ?? null,
    });
    setBusy(false);
    if (rpcError) {
      setError('Could not save. Try again.');
      return;
    }
    setActing(null);
    await reload();
  }

  return (
    <Card className="grid gap-3">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Status">
          <Select value={status} onChange={(e) => setStatus(e.target.value as ReviewStatus | 'all')}>
            {(['open', 'reviewing', 'actioned', 'dismissed'] as const).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
            <option value="all">All</option>
          </Select>
        </Field>
        <Button variant="ghost" onClick={() => void reload()}>Reload</Button>
      </div>
      {failed && <Notice tone="danger">Could not load the report.</Notice>}
      {rows === null ? (
        <p role="status" className="text-sm text-ink-soft">Loading…</p>
      ) : rows.length === 0 ? (
        <EmptyState>No reports in this status.</EmptyState>
      ) : (
        <ul className="grid gap-3">
          {rows.map((row) => (
            <li key={row.report_id} className="grid gap-2 rounded-xl border border-line bg-surface-2 p-4 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={row.category === 'other' ? 'neutral' : 'danger'}>{categoryLabel(row.category)}</Badge>
                <Badge tone={STATUS_TONE[row.review_status]}>{STATUS_LABEL[row.review_status]}</Badge>
                {row.also_blocked && <Badge>also blocked</Badge>}
                {row.reports_against_30d >= 2 && <Badge tone="warn">in 30 days {row.reports_against_30d} people reported</Badge>}
                <span className="ml-auto text-xs text-ink-soft">{dhakaTime(row.created_at)}</span>
              </div>
              <p>
                <Link className="font-semibold underline" href={`/users/${row.reporter_id}`}>{row.reporter_name ?? 'Unknown'}</Link>
                {' '}({roleName(row.reporter_role)}) reported{' '}
                <Link className="font-semibold underline" href={`/users/${row.reported_id}`}>{row.reported_name ?? 'Unknown'}</Link>
                {' '}({roleName(row.reported_role)})
              </p>
              <p className="whitespace-pre-wrap break-words text-ink-soft">{row.details ?? row.live_reason}</p>
              {row.session_kind && (
                <p className="text-xs text-ink-soft">Session: {row.session_kind === 'instant' ? "Instant call" : "Booking"} · {row.session_id}</p>
              )}
              {row.review_note && (
                <p className="text-xs text-ink-soft">Admin note ({row.reviewed_at ? dhakaTime(row.reviewed_at) : ''}): {row.review_note}</p>
              )}
              {can('users.manage') && (
                <div className="flex flex-wrap gap-2">
                  {row.review_status !== 'reviewing' && <Button variant="ghost" onClick={() => setDeciding({ row, to: 'reviewing' })}>Viewing</Button>}
                  {row.review_status !== 'actioned' && (
                    <>
                      {([['a', 'Guest'], ['b', 'Shrota']] as const).map(([role, label]) => {
                        const target = row.reported_role === role ? row.reported_id : row.reporter_role === role ? row.reporter_id : null;
                        if (!target) return null;
                        return (
                          <span key={role} className="contents">
                            <Button onClick={() => setActing({ row, action: 'chat_suspend', target, who: label })}>{label} chat 7 din suspend</Button>
                            <Button onClick={() => setActing({ row, action: 'ban', target, who: label })}>{label} account bondho</Button>
                          </span>
                        );
                      })}
                      <Button onClick={() => setActing({ row, action: 'separate' })}>Dujoner call o message bondho</Button>
                    </>
                  )}
                  {row.review_status !== 'dismissed' && <Button variant="ghost" onClick={() => setDeciding({ row, to: 'dismissed' })}>Cancel</Button>}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <ReasonDialog
        reasons={["রিপোর্টের তথ্য যাচাই করে ব্যবস্থা নেওয়া হয়েছে", "নিয়ম ভঙ্গের প্রমাণ পাওয়া গেছে"]}
        open={acting !== null}
        title={acting ? ACTION_TITLE[acting.action] : ''}
        summary={acting && (
          <p>
            {acting.who ?? 'Both'} — {categoryLabel(acting.row.category)}. {ACTION_NOTE[acting.action]} The report is marked “Action taken”.
          </p>
        )}
        confirmLabel="Confirm"
        danger
        busy={busy}
        error={error}
        onConfirm={(reason) => void act(reason)}
        onClose={() => { setActing(null); setError(''); }}
      />
      <ReasonDialog
        reasons={["রিপোর্টের তথ্য পর্যালোচনা করা হয়েছে", "সাপোর্টের মাধ্যমে যাচাই করা হয়েছে"]}
        open={deciding !== null}
        title={deciding ? `Reports: ${STATUS_LABEL[deciding.to]}` : ''}
        summary={deciding && (
          <p>
            {deciding.row.reported_name} — {categoryLabel(deciding.row.category)}. If suspend/ban is needed, do it from the Users page; here only
            the decision and reason are saved.
          </p>
        )}
        confirmLabel="Save"
        danger={deciding?.to === 'dismissed'}
        busy={busy}
        error={error}
        onConfirm={(reason) => void decide(reason)}
        onClose={() => { setDeciding(null); setError(''); }}
      />
    </Card>
  );
}

function ReviewQueue({ onMissing }: { onMissing: () => void }) {
  const { can } = useAdminSession();
  const { rows, failed, reload } = useLoad<QueueRow>('admin_safety_review_queue', {}, onMissing);
  const [clearing, setClearing] = useState<QueueRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function clear(reason: string) {
    if (!clearing) return;
    setBusy(true);
    setError('');
    const { error: rpcError } = await getSupabase().rpc('admin_safety_clear_review', { p_user: clearing.user_id, p_reason: reason });
    setBusy(false);
    if (rpcError) {
      setError("Could not save. Try again.");
      return;
    }
    setClearing(null);
    await reload();
  }

  const counts = (r: QueueRow): [ReviewSignal, number][] => [
    ['reports', r.reports], ['low_ratings', r.low_ratings], ['listener_late', r.late],
    ['listener_no_show', r.no_show], ['listener_early_end', r.early_end],
  ];

  return (
    <Card className="grid gap-3">
      <p className="text-sm text-ink-soft">
        Users who exceed the limit appear here. Marking "Seen" removes them from the pending list; they return if a new signal arrives.
      </p>
      {failed && <Notice tone="danger">Could not load the review list.</Notice>}
      {rows === null ? (
        <p role="status" className="text-sm text-ink-soft">Loading…</p>
      ) : rows.length === 0 ? (
        <EmptyState>No one to review right now.</EmptyState>
      ) : (
        <ul className="grid gap-3">
          {rows.map((row) => (
            <li key={row.user_id} className="grid gap-2 rounded-xl border border-line bg-surface-2 p-4 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <Link className="font-semibold underline" href={`/users/${row.user_id}`}>{row.nickname}</Link>
                <Badge>{roleName(row.role)}</Badge>
                {row.average_rating !== null && <Badge tone="primary">★ {row.average_rating} ({row.total_ratings})</Badge>}
                <span className="ml-auto text-xs text-ink-soft">Last signal {dhakaTime(row.last_signal_at)}</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {counts(row).filter(([, n]) => n > 0).map(([signal, n]) => (
                  <Badge key={signal} tone={row.flagged_signals.includes(signal) ? 'danger' : 'neutral'}>
                    {REVIEW_SIGNAL_LABELS[signal]}: {n}
                  </Badge>
                ))}
              </div>
              {can('users.manage') && (
                <div>
                  <Button variant="ghost" onClick={() => setClearing(row)}>Seen</Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <ReasonDialog
        reasons={["অ্যাকাউন্ট পর্যালোচনা সম্পন্ন", "তথ্য যাচাই করা হয়েছে"]}
        open={clearing !== null}
        title={clearing ? `${clearing.nickname}: review done?` : ''}
        summary={<p>will move out of the pending list. A new report/late/no-show brings it back.</p>}
        confirmLabel="Save"
        busy={busy}
        error={error}
        onConfirm={(reason) => void clear(reason)}
        onClose={() => { setClearing(null); setError(''); }}
      />
    </Card>
  );
}

function Thresholds({ onMissing }: { onMissing: () => void }) {
  const { can } = useAdminSession();
  const { rows, failed, reload } = useLoad<ThresholdRow>('admin_safety_thresholds', {}, onMissing);
  const [edit, setEdit] = useState<{ signal: ReviewSignal; min: string; days: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const min = Number(edit?.min);
  const days = Number(edit?.days);
  const valid = edit !== null && Number.isInteger(min) && min >= 1 && min <= 100 && Number.isInteger(days) && days >= 1 && days <= 365;
  const [confirming, setConfirming] = useState(false);

  async function save(reason: string) {
    if (!edit || !valid) return;
    setBusy(true);
    setError('');
    const { error: rpcError } = await getSupabase().rpc('admin_safety_set_threshold', {
      p_signal: edit.signal, p_min_count: min, p_window_days: days, p_reason: reason,
    });
    setBusy(false);
    if (rpcError) {
      setError("Could not save. Try again.");
      return;
    }
    setConfirming(false);
    setEdit(null);
    await reload();
  }

  return (
    <Card className="grid gap-3">
      <p className="text-sm text-ink-soft">
        "Repeat" means how many times within how many days. Reports count distinct people; the remaining signals count every event.
      </p>
      {failed && <Notice tone="danger">Could not load the limit.</Notice>}
      {rows === null ? (
        <p role="status" className="text-sm text-ink-soft">Loading…</p>
      ) : (
        <ul className="grid gap-2">
          {rows.map((row) => (
            <li key={row.signal} className="flex flex-wrap items-end gap-3 rounded-xl bg-surface-2 p-3 text-sm">
              <span className="min-w-40 font-semibold">{REVIEW_SIGNAL_LABELS[row.signal]}</span>
              {edit?.signal === row.signal ? (
                <>
                  <Field label="How many times"><Input inputMode="numeric" value={edit.min} onChange={(e) => setEdit({ ...edit, min: e.target.value })} /></Field>
                  <Field label="Within how many days"><Input inputMode="numeric" value={edit.days} onChange={(e) => setEdit({ ...edit, days: e.target.value })} /></Field>
                  <Button disabled={!valid} onClick={() => setConfirming(true)}>Save</Button>
                  <Button variant="ghost" onClick={() => setEdit(null)}>Cancel</Button>
                </>
              ) : (
                <>
                  <span>{row.min_count} times / {row.window_days} days</span>
                  {can('users.manage') && (
                    <Button variant="ghost" onClick={() => setEdit({ signal: row.signal, min: String(row.min_count), days: String(row.window_days) })}>
                      Change
                    </Button>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <ReasonDialog
        reasons={["পর্যালোচনার সীমা হালনাগাদ", "পর্যবেক্ষণের সময় পরিবর্তন"]}
        open={confirming}
        title="Change the limit?"
        summary={edit && <p>{REVIEW_SIGNAL_LABELS[edit.signal]}: {edit.min} times / {edit.days} days</p>}
        confirmLabel="Save"
        busy={busy}
        error={error}
        onConfirm={(reason) => void save(reason)}
        onClose={() => { setConfirming(false); setError(''); }}
      />
    </Card>
  );
}

/** Row of public.admin_call_feedback (live-sql/51_call_feedback.sql). Private: never shown to the other person, not part of any rating. */
interface FeedbackRow {
  created_at: string; kind: 'liked' | 'disliked'; dispatch_id: string;
  from_id: string; from_name: string | null; from_role: 'a' | 'b' | null;
  about_id: string; about_name: string | null; about_role: 'a' | 'b' | null;
}

function CallFeedback({ onMissing }: { onMissing: () => void }) {
  const [kind, setKind] = useState<'all' | 'liked' | 'disliked'>('all');
  const { rows, failed } = useLoad<FeedbackRow>('admin_call_feedback', { p_kind: kind, p_limit: 200 }, onMissing);
  return (
    <Card>
      <p className="mb-3 text-sm text-ink-soft">Answers people gave after a call ("liked" / "did not like"). Only admin sees this. It is not a star rating and does not change anyone's public rating.</p>
      <Field label="Show">
        <Select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
          <option value="all">All</option>
          <option value="liked">Liked</option>
          <option value="disliked">Did not like</option>
        </Select>
      </Field>
      {failed && <Notice tone="danger">Could not load the feedback.</Notice>}
      {rows === null ? (
        <p role="status" className="text-sm text-ink-soft">Loading…</p>
      ) : rows.length === 0 ? (
        <EmptyState>No feedback yet.</EmptyState>
      ) : (
        <ul className="mt-3 grid gap-2">
          {rows.map((r) => (
            <li key={`${r.dispatch_id}-${r.from_id}`} className="flex flex-wrap items-center gap-3 rounded-xl bg-surface-2 p-3 text-sm">
              <Badge tone={r.kind === 'liked' ? 'ok' : 'danger'}>{r.kind === 'liked' ? 'Liked' : 'Did not like'}</Badge>
              <span><b>{r.from_name ?? '?'}</b> ({roleName(r.from_role)}) → <b>{r.about_name ?? '?'}</b> ({roleName(r.about_role)})</span>
              <span className="text-ink-soft">{dhakaTime(r.created_at)}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
