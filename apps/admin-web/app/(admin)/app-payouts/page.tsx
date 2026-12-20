'use client';

import { useCallback, useEffect, useState } from 'react';
import { RequirePermission } from '@/src/components/AdminShell';
import { CashRequestQueue } from '@/src/components/CashRequestQueue';
import { useAdminSession } from '@/src/lib/admin-session';
import { dhakaTime, taka } from '@/src/lib/format';
import {
  APP_PAYOUT_METHODS,
  appPayoutErrorText,
  approveAppPayout,
  loadAppPayouts,
  loadAppPayoutSettings,
  markAppPayoutPaid,
  rejectAppPayout,
  saveAppPayoutSettings,
  type AppPayoutSettings,
  TRX_PATTERN,
  type AppPayoutRow,
  type AppPayoutStatus,
} from '@/src/lib/operations';
import { Badge, Button, Card, cx, EmptyState, Field, Input, Notice, PageHeader } from '@/src/ui/primitives';
import { ReasonDialog } from '@/src/ui/ReasonDialog';

const TABS: { status: AppPayoutStatus; label: string }[] = [
  { status: 'pending', label: "Pending" },
  { status: 'approved', label: "Approved" },
  { status: 'paid', label: "Paid" },
  { status: 'rejected', label: "Cancel" },
  { status: 'cancelled', label: "Listener cancel" },
];

type Action =
  | { row: AppPayoutRow; action: 'approve' | 'paid' | 'reject'; reference: string | null }
  | { row: null; action: 'kyc_switch'; reference: null };

export default function AppPayoutsPage() {
  return (
    <RequirePermission permission="payouts.read">
      <AppPayouts />
    </RequirePermission>
  );
}

function AppPayouts() {
  const { can } = useAdminSession();
  const canManage = can('payouts.manage');
  const [status, setStatus] = useState<AppPayoutStatus>('pending');
  const [offset, setOffset] = useState(0);
  const [rows, setRows] = useState<AppPayoutRow[] | null>(null);
  const [note, setNote] = useState<{ tone: 'ok' | 'warn' | 'danger'; text: string } | null>(null);
  const [pending, setPending] = useState<Action | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [settings, setSettings] = useState<AppPayoutSettings | null>(null);

  const load = useCallback(async () => {
    setRows(null);
    const loaded = await loadAppPayoutSettings();
    setSettings(loaded.state === 'ok' ? loaded.data : null);
    const result = await loadAppPayouts(status, offset);
    if (result.state === 'missing') setNote({ tone: 'warn', text: "The withdrawal server migration (20261217000000) has not been applied yet." });
    else if (result.state === 'error') setNote({ tone: 'danger', text: "Could not load the list." });
    setRows(result.state === 'ok' ? result.data ?? [] : []);
  }, [status, offset]);

  useEffect(() => {
    void load();
  }, [load]);

  async function confirm(reason: string) {
    if (!pending) return;
    setBusy(true);
    setError('');
    const { row, action, reference } = pending;
    const result = action === 'kyc_switch'
      ? (settings ? await saveAppPayoutSettings({ ...settings, kyc_required: !settings.kyc_required }, reason) : { state: 'error' as const, message: '' })
      : action === 'approve' ? await approveAppPayout(row.id, reason)
      : action === 'paid' ? await markAppPayoutPaid(row.id, reference ?? '', reason)
      : await rejectAppPayout(row.id, reason);
    setBusy(false);
    if (result.state !== 'ok') {
      setError(result.state === 'missing' ? 'The withdrawal server migration is not applied.' : appPayoutErrorText(result.message));
      return;
    }
    setPending(null);
    setNote({ tone: 'ok', text: "Saved and written to the audit log." });
    await load();
  }

  const total = rows?.[0]?.total ?? 0;

  return (
    <>
      <PageHeader
        title="App withdrawals"
        description="শ্রোতার সব উত্তোলন রিকোয়েস্ট। প্রতিটি সিদ্ধান্তের কারণ অডিট লগে থাকে।"
      />
      <div className="grid gap-4">
        <section aria-labelledby="wallet-withdrawals-heading" className="grid gap-3">
          <h2 id="wallet-withdrawals-heading" className="text-lg font-bold">ওয়ালেট থেকে উত্তোলন</h2>
          <CashRequestQueue withdrawalsOnly />
        </section>
        <section aria-labelledby="app-withdrawals-heading" className="mt-2 grid gap-4 border-t border-line pt-4">
          <h2 id="app-withdrawals-heading" className="text-lg font-bold">শ্রোতা অ্যাপ থেকে উত্তোলন</h2>
          {note && <Notice tone={note.tone}>{note.text}</Notice>}
          {settings && (
            <Card className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-bold">Withdrawal without identity verification: {settings.kyc_required ? "Off (identity verification required)" : "will continue (identity verification optional)"}</p>
                <p className="text-sm text-ink-soft">When on, requests, approvals and payments all require completed identity verification.</p>
              </div>
              {canManage && (
                <Button variant="secondary" onClick={() => setPending({ row: null, action: 'kyc_switch', reference: null })}>
                  {settings.kyc_required ? "Make identity verification optional" : "Make identity verification mandatory"}
                </Button>
              )}
            </Card>
          )}
          {!canManage && <Notice>You have view-only access (account numbers hidden). Approve/paid/cancel is for the Owner or Finance role.</Notice>}

          <div className="inline-flex flex-wrap rounded-xl border border-line bg-surface p-1">
            {TABS.map((tab) => (
              <button
                key={tab.status}
                type="button"
                aria-pressed={status === tab.status}
                onClick={() => { setStatus(tab.status); setOffset(0); }}
                className={cx('rounded-lg px-4 py-2 text-sm font-semibold', status === tab.status ? 'bg-primary text-on-primary' : 'text-ink-soft hover:text-ink')}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {!rows ? (
            <p role="status" className="text-sm text-ink-soft">Loading…</p>
          ) : !rows.length ? (
            <EmptyState>No requests in this tab.</EmptyState>
          ) : (
            <div className="grid gap-3 lg:grid-cols-2">
              {rows.map((row) => (
                <PayoutCard key={row.id} row={row} kycRequired={settings?.kyc_required ?? false} canManage={canManage} onAction={(action, reference) => setPending({ row, action, reference })} />
              ))}
            </div>
          )}

          {(offset > 0 || total > offset + 25) && (
            <div className="flex justify-between">
              <Button variant="secondary" disabled={offset === 0} onClick={() => setOffset(offset - 25)}>Previous</Button>
              <Button variant="secondary" disabled={total <= offset + 25} onClick={() => setOffset(offset + 25)}>Next</Button>
            </div>
          )}
        </section>
      </div>

      <ReasonDialog
        reasons={pending?.action === "kyc_switch" ? ["উত্তোলনের যাচাই নীতি আপডেট"] : pending?.action === "paid" ? ["টাকা পাঠানো হয়েছে"] : pending?.action === "approve" ? ["উত্তোলনের তথ্য যাচাই করা হয়েছে"] : ["উত্তোলনের তথ্য মেলেনি", "ব্যবহারকারীর অনুরোধে"]}
        open={pending !== null}
        title={pending?.action === 'kyc_switch' ? (settings?.kyc_required ? "Make identity verification optional?" : "Make identity verification mandatory?")
          : pending?.action === 'paid' ? "Record the withdrawal as paid?" : pending?.action === 'approve' ? "Approve the withdrawal?" : "Cancel the withdrawal?"}
        summary={
          pending?.action === 'kyc_switch' ? (
            <>{settings?.kyc_required ? "Withdrawal requests can be made even without identity verification." : "From now on no withdrawal happens without completed identity verification (pending requests will not be paid either)."}</>
          ) : pending ? (
            <>
              {pending.row.nickname} · {taka(pending.row.paisa)} · {APP_PAYOUT_METHODS[pending.row.method]} {pending.row.account_number}
              {pending.reference && <> · TrxID {pending.reference.toUpperCase()}</>}
              {pending.action === 'reject' && <><br />The money goes back to the Listener’s wallet.</>}
            </>
          ) : null
        }
        confirmLabel={pending?.action === 'reject' ? "Cancel" : 'Nishchit'}
        danger={pending?.action === 'reject'}
        busy={busy}
        error={error}
        onConfirm={(reason) => void confirm(reason)}
        onClose={() => { setPending(null); setError(''); }}
      />
    </>
  );
}

function PayoutCard({ row, kycRequired, canManage, onAction }: {
  row: AppPayoutRow;
  kycRequired: boolean;
  canManage: boolean;
  onAction: (action: 'approve' | 'paid' | 'reject', reference: string | null) => void;
}) {
  const [paying, setPaying] = useState(false);
  const [reference, setReference] = useState('');
  const open = row.status === 'pending' || row.status === 'approved';
  const kycOk = row.kyc_verified || !kycRequired;
  const canPay = open && row.payable_now && kycOk && !row.blocked;

  return (
    <Card className="grid gap-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-bold">{row.nickname ?? row.listener_id.slice(0, 8)}</p>
          <p className="text-2xl font-bold tabular-nums">{taka(row.paisa)}</p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <Badge tone={row.kyc_verified ? 'ok' : kycRequired ? 'danger' : 'warn'}>{row.kyc_verified ? "Identity verification OK" : "No identity verification"}</Badge>
          {row.blocked && <Badge tone="danger">Suspended</Badge>}
          {row.shared_account && <Badge tone="warn">Another Listener also uses this number</Badge>}
        </div>
      </div>
      <dl className="grid gap-1 text-sm text-ink-soft">
        <div>Request: {dhakaTime(row.created_at)}</div>
        <div className="break-all">{APP_PAYOUT_METHODS[row.method]} · {row.account_number} · {row.account_name}</div>
        {row.method === 'bank' && <div>{row.bank_name}, {row.branch} · Routing {row.routing_number}</div>}
        {row.legal_name && <div>Identity verification name: {row.legal_name}{row.legal_name.trim().toLowerCase() !== row.account_name.trim().toLowerCase() && ' (does not match the account name, verify)'}</div>}
        {row.open_due_paisa > 0 && <div>Booking due: {taka(row.open_due_paisa)}</div>}
        <div>Withdrawal payment days: {row.due_on}{open && !row.payable_now && ' (not due yet)'}</div>
        {row.ref && <div>TrxID {row.ref}</div>}
        {row.reason && <div>Reason: {row.reason}</div>}
        {row.reviewed_by_name && <div>Review: {row.reviewed_by_name}{row.reviewed_at && ` · ${dhakaTime(row.reviewed_at)}`}</div>}
      </dl>
      {canManage && open && !paying && (
        <div className="flex flex-wrap gap-2">
          {row.status === 'pending' && <Button variant="secondary" disabled={!kycOk} onClick={() => onAction('approve', null)}>Approve</Button>}
          <Button disabled={!canPay} onClick={() => setPaying(true)}>Record as paid</Button>
          <Button variant="secondary" onClick={() => onAction('reject', null)}>Cancel</Button>
        </div>
      )}
      {canManage && open && paying && (
        <form
          className="grid gap-3 rounded-xl bg-surface-2 p-3"
          onSubmit={(event) => {
            event.preventDefault();
            onAction('paid', reference.trim());
            setPaying(false);
          }}
        >
          <Field label="Payment TrxID" hint="4-40 English letters/digits">
            <Input required pattern={TRX_PATTERN} value={reference} onChange={(e) => setReference(e.target.value)} />
          </Field>
          <div className="flex gap-2">
            <Button type="submit">Next step</Button>
            <Button type="button" variant="secondary" onClick={() => setPaying(false)}>Keep</Button>
          </div>
        </form>
      )}
    </Card>
  );
}
