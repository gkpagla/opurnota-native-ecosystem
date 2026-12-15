'use client';

import { useCallback, useEffect, useState } from 'react';
import { RequirePermission } from '@/src/components/AdminShell';
import { useAdminSession } from '@/src/lib/admin-session';
import { dhakaTime } from '@/src/lib/format';
import { DOC_TYPES, kycErrorText, loadKycQueue, reviewKyc, revokeKyc, type KycRow, type KycStatus } from '@/src/lib/operations';
import { Badge, Button, Card, cx, EmptyState, Notice, PageHeader } from '@/src/ui/primitives';
import { ReasonDialog } from '@/src/ui/ReasonDialog';

const FILTERS: Array<{ id: KycStatus; label: string }> = [
  { id: 'pending', label: "অপেক্ষমাণ" },
  { id: 'approved', label: "অনুমোদিত" },
  { id: 'rejected', label: "বাতিল" },
  { id: 'revoked', label: "প্রত্যাহৃত" },
];

const TONE = { pending: 'warn', approved: 'ok', rejected: 'danger', revoked: 'neutral' } as const;

type Pending = { kind: 'approve' | 'reject' | 'revoke'; row: KycRow };

export default function KycPage() {
  return (
    <RequirePermission permission="kyc.read">
      <Kyc />
    </RequirePermission>
  );
}

function Kyc() {
  const { can } = useAdminSession();
  const canManage = can('kyc.manage');
  const [status, setStatus] = useState<KycStatus>('pending');
  const [offset, setOffset] = useState(0);
  const [rows, setRows] = useState<KycRow[] | null>(null);
  const [missing, setMissing] = useState(false);
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    setRows(null);
    const result = await loadKycQueue(status, offset);
    setMissing(result.state === 'missing');
    setFailed(result.state === 'error');
    setRows(result.state === 'ok' ? result.data ?? [] : []);
  }, [status, offset]);

  useEffect(() => {
    void load();
  }, [load]);

  async function confirm(reason: string) {
    if (!pending) return;
    setBusy(true);
    setError('');
    const result =
      pending.kind === 'revoke'
        ? await revokeKyc(pending.row.listener_id, reason)
        : await reviewKyc(pending.row.id, pending.kind, reason);
    setBusy(false);
    if (result.state !== 'ok') {
      setError(result.state === 'missing' ? 'পরিচয় যাচাইয়ের মাইগ্রেশন প্রয়োগ করা হয়নি।' : kycErrorText(result.message));
      return;
    }
    setMessage(
      pending.kind === 'approve'
        ? `${pending.row.nickname ?? "শ্রোতা"} পরিচয় যাচাই সম্পন্ন. এখন উত্তোলন আর রেফারেল পুরস্কার ছেড়ে দিন হতে পারবে.`
        : pending.kind === 'reject'
          ? 'পরিচয় যাচাইয়ের অনুরোধ বাতিল হয়েছে। শ্রোতা আবার জমা দিতে পারবেন।'
          : 'পরিচয় যাচাই প্রত্যাহার করা হয়েছে।',
    );
    setPending(null);
    await load();
  }

  const total = rows?.[0]?.total ?? 0;

  return (
    <>
      <PageHeader
        title="পরিচয় যাচাই"
        description="শ্রোতার পরিচয় যাচাইয়ের অনুরোধ পর্যালোচনা করুন। ১৮ বছরের কম হলে অনুমোদন দেওয়া যায় না। প্রতিটি সিদ্ধান্তের কারণ নিরীক্ষা লগে লেখা হয়।"
      />
      <div className="grid gap-4">
        {missing && <Notice tone="warn">পরিচয় যাচাই মাইগ্রেশন (20261214020000_admin_operations.sql) এখনও এই ডেটাবেসে নেই. স্টেজিং-এ প্রয়োগ করলে কাজ করবে.</Notice>}
        {failed && <Notice tone="danger">পরিচয় যাচাই তালিকা লোড করা যায়নি.</Notice>}
        {message && <Notice tone="ok">{message}</Notice>}
        <Notice>
          নথির chobi রাখার private storage স্টেজিং-এ আসবে (step 8). এখন পর্যালোচক মূল নথি মিলিয়ে দেখে শেষ ৪ অক্ষর আর জন্ম তারিখ মিলিয়ে নেবেন.
        </Notice>
        {!canManage && <Notice>আপনার শুধু দেখার অনুমতি আছে. Approve/reject মালিক বা পরিচালনা বিভাগ ভূমিকার কাজ.</Notice>}

        <div className="inline-flex w-fit flex-wrap rounded-xl border border-line bg-surface p-1">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={status === f.id}
              onClick={() => { setStatus(f.id); setOffset(0); }}
              className={cx('rounded-lg px-4 py-2 text-sm font-semibold', status === f.id ? 'bg-primary text-on-primary' : 'text-ink-soft hover:text-ink')}
            >
              {f.label}
            </button>
          ))}
        </div>

        {rows === null ? (
          <p role="status" className="text-sm text-ink-soft">লোড হচ্ছে…</p>
        ) : rows.length === 0 ? (
          <EmptyState>এই talikay কোনো পরিচয় যাচাই অনুরোধ নেই.</EmptyState>
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {rows.map((row) => (
              <Card key={row.id} className="grid gap-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-bold">{row.nickname ?? row.listener_id.slice(0, 8)}</p>
                    <p className="text-xs text-ink-soft">Submit: {dhakaTime(row.submitted_at)}</p>
                  </div>
                  <Badge tone={TONE[row.status]}>{row.status}</Badge>
                </div>
                <dl className="grid grid-cols-2 gap-2 text-sm">
                  {[
                    ['Legal name', row.legal_name],
                    ['Boyosh', `${row.age} bochor`],
                    ['Jonmo tarikh', row.date_of_birth],
                    ['Document', `${DOC_TYPES[row.doc_type]} · ****${row.doc_last4}`],
                  ].map(([label, value]) => (
                    <div key={label} className="rounded-xl bg-surface-2 px-3 py-2">
                      <dt className="text-xs text-ink-soft">{label}</dt>
                      <dd className="font-semibold">{value}</dd>
                    </div>
                  ))}
                </dl>
                {row.age < 18 && <Notice tone="danger">18 বছরের কম. অনুমোদন করা যাবে না.</Notice>}
                {row.reviewed_at && (
                  <p className="text-xs text-ink-soft">
                    {row.reviewed_by_name ?? "অ্যাডমিন"} · {dhakaTime(row.reviewed_at)}
                    {row.review_reason && <span className="block text-ink">কারণ: {row.review_reason}</span>}
                  </p>
                )}
                {canManage && row.status === 'pending' && (
                  <div className="flex gap-2">
                    <Button disabled={row.age < 18} onClick={() => setPending({ kind: 'approve', row })}>অনুমোদন</Button>
                    <Button variant="danger" onClick={() => setPending({ kind: 'reject', row })}>বাতিল</Button>
                  </div>
                )}
                {canManage && row.status === 'approved' && (
                  <Button variant="secondary" className="w-fit" onClick={() => setPending({ kind: 'revoke', row })}>যাচাই তুলে nin</Button>
                )}
              </Card>
            ))}
          </div>
        )}

        {(offset > 0 || total > offset + 25) && (
          <div className="flex justify-between">
            <Button variant="secondary" disabled={offset === 0} onClick={() => setOffset(offset - 25)}>আগের</Button>
            <Button variant="secondary" disabled={total <= offset + 25} onClick={() => setOffset(offset + 25)}>পরের</Button>
          </div>
        )}
      </div>

      <ReasonDialog
        open={pending !== null}
        title={pending?.kind === 'approve' ? "পরিচয় যাচাই অনুমোদন করবেন?" : pending?.kind === 'reject' ? "পরিচয় যাচাই বাতিল করবেন?" : "পরিচয় পরিচয় যাচাই তুলে নেবেন?"}
        summary={
          pending ? (
            <>
              {pending.row.nickname} · {pending.row.legal_name} · {DOC_TYPES[pending.row.doc_type]} ****{pending.row.doc_last4}
              {pending.kind === 'approve' && <><br />মূল নথি মিলিয়ে দেখেছেন to? অনুমোদন করলে উত্তোলন আর রেফারেল পুরস্কার চালু হতে পারবে.</>}
              {pending.kind === 'revoke' && <><br />উত্তোলন আর রেফারেল পুরস্কার ছেড়ে দিন আবার বন্ধ হবে.</>}
            </>
          ) : null
        }
        confirmLabel={pending?.kind === 'approve' ? "অনুমোদন" : pending?.kind === 'reject' ? "বাতিল" : "তুলে nin"}
        danger={pending?.kind !== 'approve'}
        busy={busy}
        error={error}
        onConfirm={(reason) => void confirm(reason)}
        onClose={() => { setPending(null); setError(''); }}
      />
    </>
  );
}
