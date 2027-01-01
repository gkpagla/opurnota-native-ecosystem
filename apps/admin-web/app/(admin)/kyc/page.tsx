'use client';

import { useCallback, useEffect, useState } from 'react';
import { RequirePermission } from '@/src/components/AdminShell';
import { useAdminSession } from '@/src/lib/admin-session';
import { dhakaTime } from '@/src/lib/format';
import { DOC_TYPES, kycErrorText, loadKycQueue, reviewKyc, revokeKyc, type KycRow, type KycStatus } from '@/src/lib/operations';
import { Badge, Button, Card, cx, EmptyState, Notice, PageHeader } from '@/src/ui/primitives';
import { ReasonDialog } from '@/src/ui/ReasonDialog';
import { useKeptState } from '@/src/lib/nav';

const FILTERS: Array<{ id: KycStatus; label: string }> = [
  { id: 'pending', label: "Pending" },
  { id: 'approved', label: "Approved" },
  { id: 'rejected', label: "Cancel" },
  { id: 'revoked', label: "Withdrawn" },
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
  const [status, setStatus] = useKeptState<KycStatus>('status', 'pending');
  const [offset, setOffset] = useKeptState('offset', 0);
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
      setError(result.state === 'missing' ? 'The identity verification migration is not applied.' : kycErrorText(result.message));
      return;
    }
    setMessage(
      pending.kind === 'approve'
        ? `${pending.row.nickname ?? "Listener"} Identity verification complete. Withdrawals and referral rewards can now be released.`
        : pending.kind === 'reject'
          ? 'Identity verification request cancelled. The Listener can submit again.'
          : 'Identity verification withdrawn.',
    );
    setPending(null);
    await load();
  }

  const total = rows?.[0]?.total ?? 0;

  return (
    <>
      <PageHeader
        title="Identity verification"
        description="Review Listener identity verification requests. Under-18 requests cannot be approved. Every decision’s reason is written to the audit log."
      />
      <div className="grid gap-4">
        {missing && <Notice tone="warn">The identity verification migration (20261214020000_admin_operations.sql) is not in this database yet. It will work after applying to staging.</Notice>}
        {failed && <Notice tone="danger">Could not load the identity verification list.</Notice>}
        {message && <Notice tone="ok">{message}</Notice>}
        <Notice>
          Private storage for document images will arrive in staging (step 8). For now the reviewer checks the original document and matches the last 4 characters and date of birth.
        </Notice>
        {!canManage && <Notice>You have view-only access. Approve/reject is for the Owner or Operations role.</Notice>}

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
          <p role="status" className="text-sm text-ink-soft">Loading…</p>
        ) : rows.length === 0 ? (
          <EmptyState>No identity verification requests in this list.</EmptyState>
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
                {row.age < 18 && <Notice tone="danger">Under 18. Cannot approve.</Notice>}
                {row.reviewed_at && (
                  <p className="text-xs text-ink-soft">
                    {row.reviewed_by_name ?? "Admin"} · {dhakaTime(row.reviewed_at)}
                    {row.review_reason && <span className="block text-ink">Reason: {row.review_reason}</span>}
                  </p>
                )}
                {canManage && row.status === 'pending' && (
                  <div className="flex gap-2">
                    <Button disabled={row.age < 18} onClick={() => setPending({ kind: 'approve', row })}>Approve</Button>
                    <Button variant="danger" onClick={() => setPending({ kind: 'reject', row })}>Cancel</Button>
                  </div>
                )}
                {canManage && row.status === 'approved' && (
                  <Button variant="secondary" className="w-fit" onClick={() => setPending({ kind: 'revoke', row })}>Withdraw verification</Button>
                )}
              </Card>
            ))}
          </div>
        )}

        {(offset > 0 || total > offset + 25) && (
          <div className="flex justify-between">
            <Button variant="secondary" disabled={offset === 0} onClick={() => setOffset(offset - 25)}>Previous</Button>
            <Button variant="secondary" disabled={total <= offset + 25} onClick={() => setOffset(offset + 25)}>Next</Button>
          </div>
        )}
      </div>

      <ReasonDialog
        reasons={pending?.kind === "approve" ? ["পরিচয়পত্র যাচাই করা হয়েছে"] : ["পরিচয়পত্রের তথ্য মেলেনি", "নতুন পরিচয়পত্র প্রয়োজন"]}
        open={pending !== null}
        title={pending?.kind === 'approve' ? "Approve identity verification?" : pending?.kind === 'reject' ? "Cancel identity verification?" : "Withdraw identity verification?"}
        summary={
          pending ? (
            <>
              {pending.row.nickname} · {pending.row.legal_name} · {DOC_TYPES[pending.row.doc_type]} ****{pending.row.doc_last4}
              {pending.kind === 'approve' && <><br />Did you check the original document? Approving allows withdrawals and referral rewards to be enabled.</>}
              {pending.kind === 'revoke' && <><br />Withdrawals and referral rewards will be off again after release.</>}
            </>
          ) : null
        }
        confirmLabel={pending?.kind === 'approve' ? "Approve" : pending?.kind === 'reject' ? "Cancel" : "Withdraw"}
        danger={pending?.kind !== 'approve'}
        busy={busy}
        error={error}
        onConfirm={(reason) => void confirm(reason)}
        onClose={() => { setPending(null); setError(''); }}
      />
    </>
  );
}
