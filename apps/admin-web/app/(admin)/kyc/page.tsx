'use client';

import { useCallback, useEffect, useState } from 'react';
import { RequirePermission } from '@/src/components/AdminShell';
import { useAdminSession } from '@/src/lib/admin-session';
import { dhakaTime } from '@/src/lib/format';
import { DOC_TYPES, kycErrorText, loadKycQueue, reviewKyc, revokeKyc, type KycRow, type KycStatus } from '@/src/lib/operations';
import { Badge, Button, Card, cx, EmptyState, Notice, PageHeader } from '@/src/ui/primitives';
import { ReasonDialog } from '@/src/ui/ReasonDialog';

const FILTERS: Array<{ id: KycStatus; label: string }> = [
  { id: 'pending', label: 'Pending' },
  { id: 'approved', label: 'Approved' },
  { id: 'rejected', label: 'Rejected' },
  { id: 'revoked', label: 'Revoked' },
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
      setError(result.state === 'missing' ? 'KYC migration apply hoy nai.' : kycErrorText(result.message));
      return;
    }
    setMessage(
      pending.kind === 'approve'
        ? `${pending.row.nickname ?? 'Listener'} KYC verified. Ekhon payout ar referral reward release hote parbe.`
        : pending.kind === 'reject'
          ? 'KYC reject hoyeche. Listener abar submit korte parbe.'
          : 'KYC verification tule neya hoyeche.',
    );
    setPending(null);
    await load();
  }

  const total = rows?.[0]?.total ?? 0;

  return (
    <>
      <PageHeader
        title="KYC"
        description="Listener-er KYC approve na hole payout hobe na (GK rule). 18+ na hole approve kora jay na. Shob decision karon shoho audit log-e jay."
      />
      <div className="grid gap-4">
        {missing && <Notice tone="warn">KYC migration (20261214020000_admin_operations.sql) ekhono ei database-e nei. Staging-e apply korle kaj korbe.</Notice>}
        {failed && <Notice tone="danger">KYC list load kora jayni.</Notice>}
        {message && <Notice tone="ok">{message}</Notice>}
        <Notice>
          Document-er chobi rakhar private storage staging-e asbe (step 8). Ekhon reviewer original document mile dekhe shesh 4 character ar jonmo tarikh mile niben.
        </Notice>
        {!canManage && <Notice>Apnar shudhu dekhar permission ache. Approve/reject Owner ba Operations role-er kaj.</Notice>}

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
          <p role="status" className="text-sm text-ink-soft">Load hocche…</p>
        ) : rows.length === 0 ? (
          <EmptyState>Ei talikay kono KYC request nei.</EmptyState>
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
                {row.age < 18 && <Notice tone="danger">18 bochorer kom. Approve kora jabe na.</Notice>}
                {row.reviewed_at && (
                  <p className="text-xs text-ink-soft">
                    {row.reviewed_by_name ?? 'Admin'} · {dhakaTime(row.reviewed_at)}
                    {row.review_reason && <span className="block text-ink">Karon: {row.review_reason}</span>}
                  </p>
                )}
                {canManage && row.status === 'pending' && (
                  <div className="flex gap-2">
                    <Button disabled={row.age < 18} onClick={() => setPending({ kind: 'approve', row })}>Approve</Button>
                    <Button variant="danger" onClick={() => setPending({ kind: 'reject', row })}>Reject</Button>
                  </div>
                )}
                {canManage && row.status === 'approved' && (
                  <Button variant="secondary" className="w-fit" onClick={() => setPending({ kind: 'revoke', row })}>Verification tule nin</Button>
                )}
              </Card>
            ))}
          </div>
        )}

        {(offset > 0 || total > offset + 25) && (
          <div className="flex justify-between">
            <Button variant="secondary" disabled={offset === 0} onClick={() => setOffset(offset - 25)}>Ager</Button>
            <Button variant="secondary" disabled={total <= offset + 25} onClick={() => setOffset(offset + 25)}>Porer</Button>
          </div>
        )}
      </div>

      <ReasonDialog
        open={pending !== null}
        title={pending?.kind === 'approve' ? 'KYC approve korben?' : pending?.kind === 'reject' ? 'KYC reject korben?' : 'KYC verification tule niben?'}
        summary={
          pending ? (
            <>
              {pending.row.nickname} · {pending.row.legal_name} · {DOC_TYPES[pending.row.doc_type]} ****{pending.row.doc_last4}
              {pending.kind === 'approve' && <><br />Original document mile dekhechen to? Approve korle payout ar referral reward chalu hote parbe.</>}
              {pending.kind === 'revoke' && <><br />Payout ar referral reward release abar bondho hobe.</>}
            </>
          ) : null
        }
        confirmLabel={pending?.kind === 'approve' ? 'Approve' : pending?.kind === 'reject' ? 'Reject' : 'Tule nin'}
        danger={pending?.kind !== 'approve'}
        busy={busy}
        error={error}
        onConfirm={(reason) => void confirm(reason)}
        onClose={() => { setPending(null); setError(''); }}
      />
    </>
  );
}
