'use client';

import { useState } from 'react';
import { recordClientAudit } from '../lib/audit';
import { parseTaka, taka } from '../lib/format';
import { getSupabase } from '../lib/supabase';
import { Button, Field, Input, Notice } from '../ui/primitives';
import { ReasonDialog } from '../ui/ReasonDialog';

/**
 * Direct Guest wallet credit through the live admin_adjust_cash (unchanged).
 * Like the live ManualCredit, one request id is kept until success, so a retry never credits twice.
 * Difference from live: a reason is mandatory and an audit entry is written (GK rule).
 * The live RPC only credits Group A (Guest) and only positive amounts; there is no debit.
 */
export function WalletCredit({ userId, nickname, onDone }: { userId: string; nickname: string; onDone: () => void }) {
  const [amount, setAmount] = useState('');
  const [paisa, setPaisa] = useState<number | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ tone: 'ok' | 'warn' | 'danger'; text: string } | null>(null);

  async function credit(reason: string) {
    if (paisa === null) return;
    const id = requestId ?? crypto.randomUUID();
    setRequestId(id);
    setBusy(true);
    setError('');
    // Live note limit is 200 characters.
    const { error: rpcError } = await getSupabase().rpc('admin_adjust_cash', {
      p_id: id, p_user: userId, p_paisa: paisa, p_reason: reason.slice(0, 200),
    });
    if (rpcError) {
      setBusy(false);
      if (rpcError.code === '42501') {
        setRequestId(null);
        setError('Admin account-e abar login korun (MFA).');
      } else {
        setError('Taka joma nishchit hoyni. Eki tottho diye abar try korun.');
      }
      return;
    }
    const audited = await recordClientAudit({
      action: 'wallet.credit',
      targetType: 'account',
      targetId: userId,
      reason,
      after: { paisa, request_id: id },
    });
    setBusy(false);
    setPaisa(null);
    setRequestId(null);
    setAmount('');
    setResult(
      audited
        ? { tone: 'ok', text: `${taka(paisa)} jog hoyeche, audit log-e lekha hoyeche.` }
        : { tone: 'warn', text: `${taka(paisa)} jog hoyeche, kintu audit entry lekha jayni.` },
    );
    onDone();
  }

  return (
    <div className="grid gap-3 rounded-xl border border-line p-3">
      <h3 className="text-sm font-bold">Wallet-e taka jog (Guest)</h3>
      {result && <Notice tone={result.tone}>{result.text}</Notice>}
      <form
        className="grid gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          const value = parseTaka(amount);
          if (value === null || value <= 0 || value > 100_000_000) {
            setResult({ tone: 'danger', text: 'Takar poriman thik moto likhun.' });
            return;
          }
          setResult(null);
          setPaisa(value);
        }}
      >
        <Field label="Poriman (taka)">
          <Input inputMode="decimal" required value={amount} readOnly={Boolean(requestId)} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <Button type="submit" variant="secondary">Taka jog korun</Button>
      </form>
      <ReasonDialog
        open={paisa !== null}
        title="Wallet-e taka jog korben?"
        summary={<>{nickname}-er wallet-e {paisa !== null ? taka(paisa) : ''} jog hobe. Ferot newar (debit) option live-e nei.</>}
        confirmLabel="Jog korun"
        busy={busy}
        error={error}
        onConfirm={(reason) => void credit(reason)}
        onClose={() => { if (!busy) { setPaisa(null); setError(''); } }}
      />
    </div>
  );
}
