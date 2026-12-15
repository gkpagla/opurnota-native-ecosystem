'use client';

import { useState } from 'react';
import { parseTaka, taka } from '../lib/format';
import { getSupabase } from '../lib/supabase';
import { Button, Field, Input, Notice } from '../ui/primitives';
import { ReasonDialog } from '../ui/ReasonDialog';

/**
 * Direct Guest wallet credit through admin_wallet_credit (20261214030000_admin_security_hardening.sql):
 * wallet.adjust permission + reason + the unchanged live admin_adjust_cash + audit, in one transaction.
 * Like the live ManualCredit, one request id is kept until success, so a retry never credits twice.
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
    const { error: rpcError } = await getSupabase().rpc('admin_wallet_credit', {
      p_id: id, p_user: userId, p_paisa: paisa, p_reason: reason.slice(0, 200),
    });
    if (rpcError) {
      setBusy(false);
      if (rpcError.code === '42501') {
        setRequestId(null);
        setError("অনুমতি নেই বা বহুধাপ যাচাই login লাগবে.");
      } else if (rpcError.code === 'PGRST202' || rpcError.code === '42883') {
        setRequestId(null);
        setError("নিরাপত্তার মাইগ্রেশন (20261214030000) এখনও প্রয়োগ করা হয়নি।");
      } else {
        setError("টাকা joma nishchit হয়নি. Eki tottho দিয়ে আবার try করুন.");
      }
      return;
    }
    setBusy(false);
    setPaisa(null);
    setRequestId(null);
    setAmount('');
    setResult({ tone: 'ok', text: `${taka(paisa)} যোগ হয়েছে, নিরীক্ষা লগে লেখা হয়েছে.` });
    onDone();
  }

  return (
    <div className="grid gap-3 rounded-xl border border-line p-3">
      <h3 className="text-sm font-bold">অতিথির ওয়ালেটে টাকা যোগ</h3>
      {result && <Notice tone={result.tone}>{result.text}</Notice>}
      <form
        className="grid gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          const value = parseTaka(amount);
          if (value === null || value <= 0 || value > 100_000_000) {
            setResult({ tone: 'danger', text: "টাকার পরিমাণ ঠিকমতো লিখুন." });
            return;
          }
          setResult(null);
          setPaisa(value);
        }}
      >
        <Field label="পরিমাণ (টাকা)">
          <Input inputMode="decimal" required value={amount} readOnly={Boolean(requestId)} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <Button type="submit" variant="secondary">টাকা যোগ করুন</Button>
      </form>
      <ReasonDialog
        open={paisa !== null}
        title="ওয়ালেটে টাকা যোগ করবেন?"
        summary={<>{nickname}-er ওয়ালেটে {paisa !== null ? taka(paisa) : ''} যোগ হবে. ফেরত নেওয়ার (debit) option লাইভ-এ নেই.</>}
        confirmLabel="যোগ করুন"
        busy={busy}
        error={error}
        onConfirm={(reason) => void credit(reason)}
        onClose={() => { if (!busy) { setPaisa(null); setError(''); } }}
      />
    </div>
  );
}
