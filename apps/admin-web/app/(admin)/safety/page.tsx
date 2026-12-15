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
type Tab = 'reports' | 'review' | 'thresholds';

const STATUS_LABEL: Record<ReviewStatus, string> = {
  open: "নতুন", reviewing: "দেখছি", actioned: "পদক্ষেপ neya হয়েছে", dismissed: "বাতিল (vitti নেই)",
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
  const tabs: [Tab, string][] = [['reports', "প্রতিবেদনের তালিকা"], ['review', "পর্যালোচনার তালিকা"], ['thresholds', 'Thresholds']];
  return (
    <>
      <PageHeader
        title="প্রতিবেদন ও নিরাপত্তা"
        description="অতিথি ও শ্রোতার প্রতিবেদন, ব্লক, রেটিং, দেরি ও অনুপস্থিতির তথ্য দেখুন। সিদ্ধান্তের কারণ নিরীক্ষা লগে থাকে। স্থগিত বা নিষিদ্ধ করতে ব্যবহারকারী পৃষ্ঠায় যান।"
      />
      {missing && (
        <Notice tone="warn" title="Safety মাইগ্রেশন এখনও প্রয়োগ হয়নি">
          এই ডেটাবেসে admin_safety_* function নেই. পরীক্ষামূলক পরিবেশে supabase/sandbox/migrations/20261215000000_safety_rating_report_block.sql প্রয়োগ করুন (প্রোডাকশন-এ জিকের OK ছাড়া না).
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
      setError("সংরক্ষণ করা যায়নি. আবার try করুন.");
      return;
    }
    setDeciding(null);
    await reload();
  }

  return (
    <Card className="grid gap-3">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="অবস্থা">
          <Select value={status} onChange={(e) => setStatus(e.target.value as ReviewStatus | 'all')}>
            {(['open', 'reviewing', 'actioned', 'dismissed'] as const).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
            <option value="all">সব</option>
          </Select>
        </Field>
        <Button variant="ghost" onClick={() => void reload()}>আবার লোড করুন</Button>
      </div>
      {failed && <Notice tone="danger">প্রতিবেদন লোড করা যায়নি.</Notice>}
      {rows === null ? (
        <p role="status" className="text-sm text-ink-soft">লোড হচ্ছে…</p>
      ) : rows.length === 0 ? (
        <EmptyState>এই অবস্থায় কোনো প্রতিবেদন নেই.</EmptyState>
      ) : (
        <ul className="grid gap-3">
          {rows.map((row) => (
            <li key={row.report_id} className="grid gap-2 rounded-xl border border-line bg-surface-2 p-4 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={row.category === 'other' ? 'neutral' : 'danger'}>{categoryLabel(row.category)}</Badge>
                <Badge tone={STATUS_TONE[row.review_status]}>{STATUS_LABEL[row.review_status]}</Badge>
                {row.also_blocked && <Badge>ব্লক-o করেছে</Badge>}
                {row.reports_against_30d >= 2 && <Badge tone="warn">30 দিনে {row.reports_against_30d} জন প্রতিবেদন করেছে</Badge>}
                <span className="ml-auto text-xs text-ink-soft">{dhakaTime(row.created_at)}</span>
              </div>
              <p>
                <Link className="font-semibold underline" href={`/users/${row.reporter_id}`}>{row.reporter_name ?? 'Unknown'}</Link>
                {' '}({roleName(row.reporter_role)}) প্রতিবেদন করেছে{' '}
                <Link className="font-semibold underline" href={`/users/${row.reported_id}`}>{row.reported_name ?? 'Unknown'}</Link>
                {' '}({roleName(row.reported_role)})
              </p>
              <p className="whitespace-pre-wrap break-words text-ink-soft">{row.details ?? row.live_reason}</p>
              {row.session_kind && (
                <p className="text-xs text-ink-soft">সেশন: {row.session_kind === 'instant' ? "Instant কল" : "বুকিং"} · {row.session_id}</p>
              )}
              {row.review_note && (
                <p className="text-xs text-ink-soft">অ্যাডমিন note ({row.reviewed_at ? dhakaTime(row.reviewed_at) : ''}): {row.review_note}</p>
              )}
              {can('users.manage') && (
                <div className="flex flex-wrap gap-2">
                  {row.review_status !== 'reviewing' && <Button variant="ghost" onClick={() => setDeciding({ row, to: 'reviewing' })}>দেখছি</Button>}
                  {row.review_status !== 'actioned' && <Button onClick={() => setDeciding({ row, to: 'actioned' })}>পদক্ষেপ নিয়েছি</Button>}
                  {row.review_status !== 'dismissed' && <Button variant="ghost" onClick={() => setDeciding({ row, to: 'dismissed' })}>বাতিল</Button>}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <ReasonDialog
        open={deciding !== null}
        title={deciding ? `প্রতিবেদন: ${STATUS_LABEL[deciding.to]}` : ''}
        summary={deciding && (
          <p>
            {deciding.row.reported_name} — {categoryLabel(deciding.row.category)}. Suspend/ban দরকার হলে ব্যবহারকারী পৃষ্ঠা থেকে করুন; এখানে শুধু
            decision আর কারণ সংরক্ষণ হয়.
          </p>
        )}
        confirmLabel="সংরক্ষণ"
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
      setError("সংরক্ষণ করা যায়নি. আবার try করুন.");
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
        সীমার বেশি সংকেত থাকলে ব্যবহারকারী এখানে আসে. &quot;দেখা হয়েছে&quot; দিলে অপেক্ষমাণ তালিকা থেকে সরে যায়, নতুন সংকেত এলে আবার আসবে.
      </p>
      {failed && <Notice tone="danger">পর্যালোচনার তালিকা লোড করা যায়নি.</Notice>}
      {rows === null ? (
        <p role="status" className="text-sm text-ink-soft">লোড হচ্ছে…</p>
      ) : rows.length === 0 ? (
        <EmptyState>এখন পর্যালোচনার জন্য কেউ নেই.</EmptyState>
      ) : (
        <ul className="grid gap-3">
          {rows.map((row) => (
            <li key={row.user_id} className="grid gap-2 rounded-xl border border-line bg-surface-2 p-4 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <Link className="font-semibold underline" href={`/users/${row.user_id}`}>{row.nickname}</Link>
                <Badge>{roleName(row.role)}</Badge>
                {row.average_rating !== null && <Badge tone="primary">★ {row.average_rating} ({row.total_ratings})</Badge>}
                <span className="ml-auto text-xs text-ink-soft">শেষ সংকেত {dhakaTime(row.last_signal_at)}</span>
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
                  <Button variant="ghost" onClick={() => setClearing(row)}>দেখা হয়েছে</Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <ReasonDialog
        open={clearing !== null}
        title={clearing ? `${clearing.nickname}: পর্যালোচনা শেষ?` : ''}
        summary={<p>অপেক্ষমাণ তালিকা থেকে shore যাবে. নতুন report/late/no-show আসলে আবার দেখাবে.</p>}
        confirmLabel="সংরক্ষণ"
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
      setError("সংরক্ষণ করা যায়নি. আবার try করুন.");
      return;
    }
    setConfirming(false);
    setEdit(null);
    await reload();
  }

  return (
    <Card className="grid gap-3">
      <p className="text-sm text-ink-soft">
        &quot;Barbar&quot; mane কতবার, কত diner মধ্যে. প্রতিবেদনে আলাদা আলাদা মানুষ gona হয়; বাকি সংকেত-এ প্রতিটি ঘটনা.
      </p>
      {failed && <Notice tone="danger">সীমা লোড করা যায়নি.</Notice>}
      {rows === null ? (
        <p role="status" className="text-sm text-ink-soft">লোড হচ্ছে…</p>
      ) : (
        <ul className="grid gap-2">
          {rows.map((row) => (
            <li key={row.signal} className="flex flex-wrap items-end gap-3 rounded-xl bg-surface-2 p-3 text-sm">
              <span className="min-w-40 font-semibold">{REVIEW_SIGNAL_LABELS[row.signal]}</span>
              {edit?.signal === row.signal ? (
                <>
                  <Field label="কতবার"><Input inputMode="numeric" value={edit.min} onChange={(e) => setEdit({ ...edit, min: e.target.value })} /></Field>
                  <Field label="কত দিনে"><Input inputMode="numeric" value={edit.days} onChange={(e) => setEdit({ ...edit, days: e.target.value })} /></Field>
                  <Button disabled={!valid} onClick={() => setConfirming(true)}>সংরক্ষণ</Button>
                  <Button variant="ghost" onClick={() => setEdit(null)}>বাতিল</Button>
                </>
              ) : (
                <>
                  <span>{row.min_count} বার / {row.window_days} দিন</span>
                  {can('users.manage') && (
                    <Button variant="ghost" onClick={() => setEdit({ signal: row.signal, min: String(row.min_count), days: String(row.window_days) })}>
                      বদলান
                    </Button>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <ReasonDialog
        open={confirming}
        title="সীমা বদলাবেন?"
        summary={edit && <p>{REVIEW_SIGNAL_LABELS[edit.signal]}: {edit.min} বার / {edit.days} দিন</p>}
        confirmLabel="সংরক্ষণ"
        busy={busy}
        error={error}
        onConfirm={(reason) => void save(reason)}
        onClose={() => { setConfirming(false); setError(''); }}
      />
    </Card>
  );
}
