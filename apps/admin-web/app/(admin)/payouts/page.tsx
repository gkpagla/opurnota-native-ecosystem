'use client';

import { useCallback, useEffect, useState } from 'react';
import { RequirePermission } from '@/src/components/AdminShell';
import { useAdminSession } from '@/src/lib/admin-session';
import { recordClientAudit } from '@/src/lib/audit';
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
  pending: { label: 'Pending', tone: 'warn' },
  approved: { label: 'Approved', tone: 'ok' },
  paid: { label: 'Paid', tone: 'ok' },
  rejected: { label: 'Batil', tone: 'neutral' },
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
    const result = await reviewCash(row.id, action, method, reference);
    if (result.state !== 'ok') {
      setBusy(false);
      setError('Lenden nishchit hoyni. Poriman, tarikh ar TrxID jachai korun.');
      return;
    }
    const audited = await recordClientAudit({
      action:
        kind === 'deposit'
          ? action === 'rejected' ? 'cash.deposit_reject' : 'cash.deposit_approve'
          : action === 'rejected' ? 'cash.withdrawal_reject' : 'cash.withdrawal_paid',
      targetType: kind,
      targetId: row.id,
      reason,
      before: { status: row.status, paisa: row.paisa, user_id: row.user_id },
      after: { status: action, method: method ?? row.method, ref: reference },
    });
    setBusy(false);
    setPending(null);
    setMessage(
      audited
        ? { tone: 'ok', text: 'Save hoyeche, audit log-e lekha hoyeche.' }
        : { tone: 'warn', text: 'Lenden save hoyeche, kintu audit entry lekha jayni (migration apply hoyeche kina dekhun).' },
    );
    await load();
  }

  const visible = pendingOnly ? rows?.filter((r) => r.status === 'pending') : rows;
  const total = rows?.[0]?.total ?? 0;

  return (
    <>
      <PageHeader
        title="Payouts & deposits"
        description="Live taka queue (admin_cash_requests). Live rule bodlay na: TrxID, payout din (10, 20, 30 tarikh) ar poriman server-e check hoy. Protiti decision-e karon lage, audit log-e jay."
      />
      <div className="grid gap-4">
        {message && <Notice tone={message.tone}>{message.text}</Notice>}
        {failed && <Notice tone="danger">Queue load kora jayni.</Notice>}
        {!canManage && <Notice>Apnar shudhu dekhar permission ache. Paid/approve/reject Owner ba Finance role-er kaj.</Notice>}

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
                {k === 'withdrawal' ? 'Uttolon (payout)' : 'Taka joma'}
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
                {value ? 'Pending' : 'Shob'}
              </button>
            ))}
          </div>
        </div>

        {kind === 'withdrawal' && (
          <Notice tone="primary">
            GK rule: KYC chara payout hobe na. Live system ekhono KYC check kore na. KYC baki thakle lal badge dekhabe ar Paid korar age alada confirm lagbe. Server-e kora block kora hobe GK-r approval-er por (live payout rule bodlano).
            {kyc === null && ' (KYC migration ekhono apply hoy nai, tai KYC status jana jacche na.)'}
          </Notice>
        )}

        {!visible ? (
          <p role="status" className="text-sm text-ink-soft">Load hocche…</p>
        ) : !visible.length ? (
          <EmptyState>{pendingOnly ? 'Ei pata-y pending request nei.' : 'Kono request nei.'}</EmptyState>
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
            <Button variant="secondary" disabled={offset === 0} onClick={() => setOffset(offset - 25)}>Ager</Button>
            <Button variant="secondary" disabled={total <= offset + 25} onClick={() => setOffset(offset + 25)}>Porer</Button>
          </div>
        )}
      </div>

      <ReasonDialog
        open={pending !== null}
        title={
          pending?.action === 'paid' ? 'Payout paid hisebe record korben?' :
          pending?.action === 'approved' ? 'Taka joma approve korben?' :
          kind === 'withdrawal' ? 'Uttolon batil korben?' : 'Joma request batil korben?'
        }
        summary={
          pending ? (
            <>
              {pending.row.nickname} · {taka(pending.row.paisa)}
              {pending.reference && <> · TrxID {pending.reference.toUpperCase()}</>}
              {pending.action === 'rejected' && kind === 'withdrawal' && <><br />Taka abar user-er wallet-e ferot jabe (live rule).</>}
              {pending.action === 'approved' && <><br />User-er wallet-e {taka(pending.row.paisa)} jog hobe.</>}
            </>
          ) : null
        }
        confirmLabel={pending?.action === 'rejected' ? 'Batil' : 'Nishchit'}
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
            <Badge tone={kycVerified ? 'ok' : 'danger'}>{kycVerified ? 'KYC ok' : 'KYC baki'}</Badge>
          )}
        </div>
      </div>
      <dl className="grid gap-1 text-sm text-ink-soft">
        <div>Request: {dhakaTime(row.created_at)}</div>
        {row.account && <div className="break-all">{row.method ? METHODS[row.method] : '—'} · {row.account}</div>}
        {row.due_on && <div>Payout din: {row.due_on}{!due && ' (ekhono asheni)'}</div>}
        {row.ref && <div>TrxID {row.ref}</div>}
      </dl>
      {canManage && row.status === 'pending' && !open && (
        <div className="flex flex-wrap gap-2">
          <Button disabled={!due} onClick={() => setOpen(true)}>
            {withdrawal ? 'Paid record korun' : 'Joma approve'}
          </Button>
          <Button variant="secondary" onClick={() => onSubmit('rejected', null, null)}>Batil</Button>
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
            <Field label="Payment madhyom">
              <Select value={method} onChange={(e) => setMethod(e.target.value)}>
                {Object.entries(METHODS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </Select>
            </Field>
          )}
          <Field label="Payment TrxID" hint="4-40 ta English okkhor/shongkha">
            <Input required pattern={TRX_PATTERN} value={reference} onChange={(e) => setReference(e.target.value)} />
          </Field>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" required checked={checked} onChange={(e) => setChecked(e.target.checked)} className="mt-1" />
            {withdrawal ? 'Nirdharito account-e thik poriman taka pathiyechi.' : 'Payment app-e thik poriman joma hoyeche.'}
          </label>
          {kycBlocked && (
            <label className="flex items-start gap-2 text-sm font-semibold text-danger-ink">
              <input type="checkbox" required className="mt-1" />
              Ei listener-er KYC baki. Tobuo pathacchi (karon-e likhun keno).
            </label>
          )}
          <div className="flex gap-2">
            <Button type="submit">Porer dhap (karon)</Button>
            <Button variant="ghost" onClick={() => setOpen(false)}>Firun</Button>
          </div>
        </form>
      )}
    </Card>
  );
}
