'use client';

import { useCallback, useEffect, useState } from 'react';
import { RequirePermission } from '@/src/components/AdminShell';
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
  { status: 'pending', label: 'Pending' },
  { status: 'approved', label: 'Approved' },
  { status: 'paid', label: 'Paid' },
  { status: 'rejected', label: 'Batil' },
  { status: 'cancelled', label: 'Listener batil' },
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
    if (result.state === 'missing') setNote({ tone: 'warn', text: 'Payout server migration (20261217000000) ekhono apply hoy nai.' });
    else if (result.state === 'error') setNote({ tone: 'danger', text: 'Queue load kora jayni.' });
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
      setError(result.state === 'missing' ? 'Payout server migration apply hoy nai.' : appPayoutErrorText(result.message));
      return;
    }
    setPending(null);
    setNote({ tone: 'ok', text: 'Save hoyeche, audit log-e lekha hoyeche.' });
    await load();
  }

  const total = rows?.[0]?.total ?? 0;

  return (
    <>
      <PageHeader
        title="App payouts"
        description="Native Listener app-er payout (bKash, Nagad, bank). Server check kore: KYC (switch on thakle), account suspend na, booking bokeya baad, payout din (10, 20, 30). Protiti kaj-e karon lage, audit log-e jay."
      />
      <div className="grid gap-4">
        {note && <Notice tone={note.tone}>{note.text}</Notice>}
        {settings && (
          <Card className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-bold">KYC chara payout: {settings.kyc_required ? 'bondho (KYC lagbe)' : 'cholbe (KYC optional)'}</p>
              <p className="text-sm text-ink-soft">On korle KYC verified na hole request, approve ar paid kichui hobe na.</p>
            </div>
            {canManage && (
              <Button variant="secondary" onClick={() => setPending({ row: null, action: 'kyc_switch', reference: null })}>
                {settings.kyc_required ? 'KYC optional korun' : 'KYC badhyotamulok korun'}
              </Button>
            )}
          </Card>
        )}
        {!canManage && <Notice>Apnar shudhu dekhar permission ache (account number lukano). Approve/paid/batil Owner ba Finance role-er kaj.</Notice>}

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
          <p role="status" className="text-sm text-ink-soft">Load hocche…</p>
        ) : !rows.length ? (
          <EmptyState>Ei tab-e kono request nei.</EmptyState>
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {rows.map((row) => (
              <PayoutCard key={row.id} row={row} kycRequired={settings?.kyc_required ?? false} canManage={canManage} onAction={(action, reference) => setPending({ row, action, reference })} />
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
        title={pending?.action === 'kyc_switch' ? (settings?.kyc_required ? 'KYC optional korben?' : 'KYC badhyotamulok korben?')
          : pending?.action === 'paid' ? 'Payout paid hisebe record korben?' : pending?.action === 'approve' ? 'Payout approve korben?' : 'Payout batil korben?'}
        summary={
          pending?.action === 'kyc_switch' ? (
            <>{settings?.kyc_required ? 'KYC chara-o payout request kora jabe.' : 'Ekhon theke KYC verified na hole kono payout hobe na (pending request-o paid hobe na).'}</>
          ) : pending ? (
            <>
              {pending.row.nickname} · {taka(pending.row.paisa)} · {APP_PAYOUT_METHODS[pending.row.method]} {pending.row.account_number}
              {pending.reference && <> · TrxID {pending.reference.toUpperCase()}</>}
              {pending.action === 'reject' && <><br />Taka Listener-er wallet-e ferot jabe.</>}
            </>
          ) : null
        }
        confirmLabel={pending?.action === 'reject' ? 'Batil' : 'Nishchit'}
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
          <Badge tone={row.kyc_verified ? 'ok' : kycRequired ? 'danger' : 'warn'}>{row.kyc_verified ? 'KYC ok' : 'KYC nei'}</Badge>
          {row.blocked && <Badge tone="danger">Suspend</Badge>}
          {row.shared_account && <Badge tone="warn">Onno Listener-o ei number use kore</Badge>}
        </div>
      </div>
      <dl className="grid gap-1 text-sm text-ink-soft">
        <div>Request: {dhakaTime(row.created_at)}</div>
        <div className="break-all">{APP_PAYOUT_METHODS[row.method]} · {row.account_number} · {row.account_name}</div>
        {row.method === 'bank' && <div>{row.bank_name}, {row.branch} · Routing {row.routing_number}</div>}
        {row.legal_name && <div>KYC nam: {row.legal_name}{row.legal_name.trim().toLowerCase() !== row.account_name.trim().toLowerCase() && ' (account nam-er sathe mile na, check korun)'}</div>}
        {row.open_due_paisa > 0 && <div>Booking bokeya: {taka(row.open_due_paisa)}</div>}
        <div>Payout din: {row.due_on}{open && !row.payable_now && ' (ekhono asheni)'}</div>
        {row.ref && <div>TrxID {row.ref}</div>}
        {row.reason && <div>Karon: {row.reason}</div>}
        {row.reviewed_by_name && <div>Review: {row.reviewed_by_name}{row.reviewed_at && ` · ${dhakaTime(row.reviewed_at)}`}</div>}
      </dl>
      {canManage && open && !paying && (
        <div className="flex flex-wrap gap-2">
          {row.status === 'pending' && <Button variant="secondary" disabled={!kycOk} onClick={() => onAction('approve', null)}>Approve</Button>}
          <Button disabled={!canPay} onClick={() => setPaying(true)}>Paid record korun</Button>
          <Button variant="secondary" onClick={() => onAction('reject', null)}>Batil</Button>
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
          <Field label="Payment TrxID" hint="4-40 ta English okkhor/shongkha">
            <Input required pattern={TRX_PATTERN} value={reference} onChange={(e) => setReference(e.target.value)} />
          </Field>
          <div className="flex gap-2">
            <Button type="submit">Porer dhap</Button>
            <Button type="button" variant="secondary" onClick={() => setPaying(false)}>Thak</Button>
          </div>
        </form>
      )}
    </Card>
  );
}
