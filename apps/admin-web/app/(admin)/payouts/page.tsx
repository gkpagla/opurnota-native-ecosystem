'use client';

import { useCallback, useEffect, useState } from 'react';
import { RequirePermission } from '@/src/components/AdminShell';
import { useAdminSession } from '@/src/lib/admin-session';
import { dhakaTime, taka } from '@/src/lib/format';
import {
  isDue,
  loadCashQueue,
  loadKycStatus,
  METHODS,
  reviewCash,
  TRX_PATTERN,
  type CashKind,
  type CashRequest,
} from '@/src/lib/operations';
import { Badge, Button, Card, cx, EmptyState, Field, Input, Notice, PageHeader, Select } from '@/src/ui/primitives';
import { ReasonDialog } from '@/src/ui/ReasonDialog';

const STATUS = {
  pending: { label: "Pending", tone: 'warn' },
  approved: { label: "Approved", tone: 'ok' },
  paid: { label: "Paid", tone: 'ok' },
  rejected: { label: "Cancel", tone: 'neutral' },
} as const;

type Pending = { row: CashRequest; action: 'approved' | 'paid' | 'rejected'; method: string | null; reference: string | null };

export default function PayoutsPage() {
  return (
    <RequirePermission permission="payouts.read">
      <Payouts />
    </RequirePermission>
  );
}

function Payouts() {
  const { can } = useAdminSession();
  const canManage = can('payouts.manage');
  const [kind, setKind] = useState<CashKind>('withdrawal');
  const [offset, setOffset] = useState(0);
  const [pendingOnly, setPendingOnly] = useState(true);
  const [rows, setRows] = useState<CashRequest[] | null>(null);
  const [kyc, setKyc] = useState<Map<string, boolean> | null>(null);
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState<{ tone: 'ok' | 'warn'; text: string } | null>(null);

  const load = useCallback(async () => {
    setRows(null);
    const result = await loadCashQueue(kind, offset);
    setFailed(result.state !== 'ok');
    const list = result.state === 'ok' ? result.data ?? [] : [];
    setRows(list);
    setKyc(kind === 'withdrawal' ? await loadKycStatus([...new Set(list.map((r) => r.user_id))]) : null);
  }, [kind, offset]);

  useEffect(() => {
    void load();
  }, [load]);

  async function confirm(reason: string) {
    if (!pending) return;
    setBusy(true);
    setError('');
    const { row, action, method, reference } = pending;
    const result = await reviewCash(row.id, action, method, reference, reason);
    setBusy(false);
    if (result.state !== 'ok') {
      setError(
        result.state === 'missing'
          ? 'The security migration (20261214030000) has not been applied yet.'
          : result.message.includes('already processed')
            ? 'This request was already processed. Reload.'
            : 'Transaction not confirmed. Check the amount, date and transaction reference.',
      );
      return;
    }
    setPending(null);
    setMessage({ tone: 'ok', text: "Saved and written to the audit log." });
    await load();
  }

  const visible = pendingOnly ? rows?.filter((r) => r.status === 'pending') : rows;
  const total = rows?.[0]?.total ?? 0;

  return (
    <>
      <PageHeader
        title="Withdrawals &amp; deposits"
        description="Live list of withdrawals and deposits (admin_cash_requests). Transaction reference, withdrawal day (10th, 20th, 30th) and amount are checked on the server. Every decision’s reason is written to the audit log."
      />
      <div className="grid gap-4">
        {message && <Notice tone={message.tone}>{message.text}</Notice>}
        {failed && <Notice tone="danger">Could not load the list.</Notice>}
        {!canManage && <Notice>You have view-only access. Paid/approve/reject is for the Owner or Finance role.</Notice>}

        <div className="flex flex-wrap gap-2">
          <div className="inline-flex rounded-xl border border-line bg-surface p-1">
            {(['withdrawal', 'deposit'] as const).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={kind === k}
                onClick={() => { setKind(k); setOffset(0); }}
                className={cx('rounded-lg px-4 py-2 text-sm font-semibold', kind === k ? 'bg-primary text-on-primary' : 'text-ink-soft hover:text-ink')}
              >
                {k === 'withdrawal' ? "Withdrawal" : "Deposit"}
              </button>
            ))}
          </div>
          <div className="inline-flex rounded-xl border border-line bg-surface p-1">
            {[true, false].map((value) => (
              <button
                key={String(value)}
                type="button"
                aria-pressed={pendingOnly === value}
                onClick={() => setPendingOnly(value)}
                className={cx('rounded-lg px-4 py-2 text-sm font-semibold', pendingOnly === value ? 'bg-surface-3 text-ink' : 'text-ink-soft hover:text-ink')}
              >
                {value ? "Pending" : "All"}
              </button>
            ))}
          </div>
        </div>

        {kind === 'withdrawal' && (
          <Notice tone="primary">
            GK rule: no withdrawal without identity verification. The live system does not check identity verification yet. If verification is pending, a red badge is shown and a separate confirmation is required before marking paid. Server-side blocking will be added after GK approves (changing the live withdrawal rule).
            {kyc === null && ' (The identity verification migration has not been applied yet, so the status is unknown.)'}
          </Notice>
        )}

        {!visible ? (
          <p role="status" className="text-sm text-ink-soft">Loading…</p>
        ) : !visible.length ? (
          <EmptyState>{pendingOnly ? "No pending requests in this list." : "No requests."}</EmptyState>
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {visible.map((row) => (
              <CashCard
                key={row.id}
                row={row}
                kind={kind}
                kycVerified={kyc ? kyc.get(row.user_id) ?? false : null}
                canManage={canManage}
                onSubmit={(action, method, reference) => setPending({ row, action, method, reference })}
              />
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
        reasons={pending?.action === "paid" ? ["টাকা পাঠানো হয়েছে"] : pending?.action === "approved" ? ["পেমেন্ট যাচাই করা হয়েছে"] : kind === "withdrawal" ? ["উত্তোলনের তথ্য মেলেনি", "ব্যবহারকারীর অনুরোধে"] : ["পেমেন্ট পাওয়া যায়নি", "লেনদেনের তথ্য মেলেনি", "ব্যবহারকারীর অনুরোধে"]}
        open={pending !== null}
        title={
          pending?.action === 'paid' ? "Record the withdrawal as paid?" :
          pending?.action === 'approved' ? "Approve the deposit?" :
          kind === 'withdrawal' ? "Cancel the withdrawal?" : "Cancel the deposit request?"
        }
        summary={
          pending ? (
            <>
              {pending.row.nickname} · {taka(pending.row.paisa)}
              {pending.reference && <> · TrxID {pending.reference.toUpperCase()}</>}
              {pending.action === 'rejected' && kind === 'withdrawal' && <><br />The money goes back to the user’s wallet (live rule).</>}
              {pending.action === 'approved' && <><br />in the user’s wallet {taka(pending.row.paisa)} will be added.</>}
            </>
          ) : null
        }
        confirmLabel={pending?.action === 'rejected' ? "Cancel" : 'Nishchit'}
        danger={pending?.action === 'rejected'}
        busy={busy}
        error={error}
        onConfirm={(reason) => void confirm(reason)}
        onClose={() => { setPending(null); setError(''); }}
      />
    </>
  );
}

function CashCard({
  row,
  kind,
  kycVerified,
  canManage,
  onSubmit,
}: {
  row: CashRequest;
  kind: CashKind;
  kycVerified: boolean | null;
  canManage: boolean;
  onSubmit: (action: Pending['action'], method: string | null, reference: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [method, setMethod] = useState<string>('bkash');
  const [reference, setReference] = useState('');
  const [checked, setChecked] = useState(false);
  const withdrawal = kind === 'withdrawal';
  const due = !withdrawal || isDue(row.due_on);
  const kycBlocked = withdrawal && kycVerified === false;

  return (
    <Card className="grid gap-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-bold">{row.nickname ?? row.user_id.slice(0, 8)}</p>
          <p className="text-2xl font-bold tabular-nums">{taka(row.paisa)}</p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <Badge tone={STATUS[row.status].tone}>{STATUS[row.status].label}</Badge>
          {withdrawal && kycVerified !== null && (
            <Badge tone={kycVerified ? 'ok' : 'danger'}>{kycVerified ? "Identity verification OK" : "Identity verification pending"}</Badge>
          )}
        </div>
      </div>
      <dl className="grid gap-1 text-sm text-ink-soft">
        <div>Request: {dhakaTime(row.created_at)}</div>
        {row.account && <div className="break-all">{row.method ? METHODS[row.method] : '—'} · {row.account}</div>}
        {row.due_on && <div>Withdrawal payment days: {row.due_on}{!due && ' (not due yet)'}</div>}
        {row.ref && <div>TrxID {row.ref}</div>}
      </dl>
      {canManage && row.status === 'pending' && !open && (
        <div className="flex flex-wrap gap-2">
          <Button disabled={!due} onClick={() => setOpen(true)}>
            {withdrawal ? "Record as paid" : "Approve deposit"}
          </Button>
          <Button variant="secondary" onClick={() => onSubmit('rejected', null, null)}>Cancel</Button>
        </div>
      )}
      {canManage && row.status === 'pending' && open && (
        <form
          className="grid gap-3 rounded-xl bg-surface-2 p-3"
          onSubmit={(event) => {
            event.preventDefault();
            onSubmit(withdrawal ? 'paid' : 'approved', withdrawal ? null : method, reference.trim());
            setOpen(false);
          }}
        >
          {!withdrawal && (
            <Field label="Payment method">
              <Select value={method} onChange={(e) => setMethod(e.target.value)}>
                {Object.entries(METHODS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </Select>
            </Field>
          )}
          <Field label="Payment TrxID" hint="4-40 English letters/digits">
            <Input required pattern={TRX_PATTERN} value={reference} onChange={(e) => setReference(e.target.value)} />
          </Field>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" required checked={checked} onChange={(e) => setChecked(e.target.checked)} className="mt-1" />
            {withdrawal ? "Sent the exact amount to the specified account." : "The exact amount was deposited in the payment app."}
          </label>
          {kycBlocked && (
            <label className="flex items-start gap-2 text-sm font-semibold text-danger-ink">
              <input type="checkbox" required className="mt-1" />
              This Listener’s identity verification is pending. Sending anyway (write the reason).
            </label>
          )}
          <div className="flex gap-2">
            <Button type="submit">Next step (reason)</Button>
            <Button variant="ghost" onClick={() => setOpen(false)}>Back</Button>
          </div>
        </form>
      )}
    </Card>
  );
}
