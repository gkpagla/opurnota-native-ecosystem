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
  const [tag, setTag] = useState<'' | 'bkash' | 'bonus' | 'test'>('');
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
        setError("No permission, or multi-step verified login is required.");
      } else if (rpcError.code === 'PGRST202' || rpcError.code === '42883') {
        setRequestId(null);
        setError("The security migration (20261214030000) has not been applied yet.");
      } else {
        setError("Deposit not confirmed. Try again with the same details.");
      }
      return;
    }
    // Only a tag is stored for the Main Account; the credit above is unchanged.
    const tagged = await getSupabase().rpc('admin_account_tag_credit', { p_source: id, p_tag: tag });
    setBusy(false);
    setPaisa(null);
    setRequestId(null);
    setAmount('');
    setTag('');
    setResult(tagged.error
      ? { tone: 'warn', text: `${taka(paisa)} Added. It could not be tagged (it will show as "Not sorted yet" in Main Account > Admin balance).` }
      : { tone: 'ok', text: `${taka(paisa)} Added (${tag === 'bkash' ? 'bKash' : tag === 'bonus' ? 'Bonus' : 'Test purpose'}) and written to the audit log.` });
    onDone();
  }

  return (
    <div className="grid gap-3 rounded-xl border border-line p-3">
      <h3 className="text-sm font-bold">Add money to Guest wallet</h3>
      {result && <Notice tone={result.tone}>{result.text}</Notice>}
      <form
        className="grid gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          const value = parseTaka(amount);
          if (value === null || value <= 0 || value > 100_000_000) {
            setResult({ tone: 'danger', text: "Enter the amount correctly." });
            return;
          }
          if (!tag) {
            setResult({ tone: 'danger', text: "Choose bKash, Bonus or Test purpose." });
            return;
          }
          setResult(null);
          setPaisa(value);
        }}
      >
        <Field label="Amount (taka)">
          <Input inputMode="decimal" required value={amount} readOnly={Boolean(requestId)} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <Field label="What is this money?" hint="bKash = the Guest really paid. Bonus = a direct bonus. Test purpose = free or test money. Bonus and test money count as an expense when spent.">
          <select value={tag} disabled={Boolean(requestId)} onChange={(e) => setTag(e.target.value as '' | 'bkash' | 'bonus' | 'test')} className="w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm">
            <option value="">Choose…</option>
            <option value="bkash">bKash (real deposit)</option>
            <option value="bonus">Bonus (direct bonus)</option>
            <option value="test">Test purpose</option>
          </select>
        </Field>
        <Button type="submit" variant="secondary">Add money</Button>
      </form>
      <ReasonDialog
        reasons={["ম্যানুয়াল ব্যালেন্স সংশোধন", "অনুমোদিত ক্রেডিট যোগ"]}
        open={paisa !== null}
        title="Add money to the wallet?"
        summary={<>{nickname}’s wallet {paisa !== null ? taka(paisa) : ''} will be added. Debit option is not available on live.</>}
        confirmLabel="Add"
        busy={busy}
        error={error}
        onConfirm={(reason) => void credit(reason)}
        onClose={() => { if (!busy) { setPaisa(null); setError(''); } }}
      />
    </div>
  );
}

/** Deduct from a Guest or Listener wallet: admin_wallet_debit (wallet.adjust + reason + audit, idempotent, never below zero). */
export function WalletDebit({ userId, nickname, onDone }: { userId: string; nickname: string; onDone: () => void }) {
  const [amount, setAmount] = useState('');
  const [paisa, setPaisa] = useState<number | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ tone: 'ok' | 'warn' | 'danger'; text: string } | null>(null);

  async function debit(reason: string) {
    if (paisa === null) return;
    const id = requestId ?? crypto.randomUUID();
    setRequestId(id);
    setBusy(true);
    setError('');
    // Live note limit is 200 characters.
    const { error: rpcError } = await getSupabase().rpc('admin_wallet_debit', {
      p_id: id, p_user: userId, p_paisa: paisa, p_reason: reason.slice(0, 200),
    });
    if (rpcError) {
      setBusy(false);
      if (rpcError.code === '42501') {
        setRequestId(null);
        setError("No permission, or multi-step verified login is required.");
      } else if (rpcError.code === 'PGRST202' || rpcError.code === '42883') {
        setRequestId(null);
        setError("The security migration (20261214030000) has not been applied yet.");
      } else if (/Insufficient/i.test(rpcError.message)) {
        setRequestId(null);
        setError("Balance is lower than this amount.");
      } else {
        setError("Deduction not confirmed. Try again with the same details.");
      }
      return;
    }
    setBusy(false);
    setPaisa(null);
    setRequestId(null);
    setAmount('');
    setResult({ tone: 'ok', text: `${taka(paisa)} Deducted and written to the audit log.` });
    onDone();
  }

  return (
    <div className="grid gap-3 rounded-xl border border-line p-3">
      <h3 className="text-sm font-bold">Deduct money from wallet</h3>
      {result && <Notice tone={result.tone}>{result.text}</Notice>}
      <form
        className="grid gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          const value = parseTaka(amount);
          if (value === null || value <= 0 || value > 100_000_000) {
            setResult({ tone: 'danger', text: "Enter the amount correctly." });
            return;
          }
          setResult(null);
          setPaisa(value);
        }}
      >
        <Field label="Amount (taka)">
          <Input inputMode="decimal" required value={amount} readOnly={Boolean(requestId)} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <Button type="submit" variant="secondary">Deduct money</Button>
      </form>
      <ReasonDialog
        reasons={["ভুলে বেশি জমা সংশোধন", "ম্যানুয়াল ব্যালেন্স সংশোধন"]}
        open={paisa !== null}
        title="Deduct money from the wallet?"
        summary={<>{nickname}’s wallet {paisa !== null ? taka(paisa) : ''} will be deducted. This cannot be undone.</>}
        confirmLabel="Deduct"
        busy={busy}
        error={error}
        onConfirm={(reason) => void debit(reason)}
        onClose={() => { if (!busy) { setPaisa(null); setError(''); } }}
      />
    </div>
  );
}
