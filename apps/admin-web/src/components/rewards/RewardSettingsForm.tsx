'use client';

import { useCallback, useEffect, useState } from 'react';
import { dhakaTime, paisaToInput, parseTaka, taka } from '../../lib/format';
import { loadRewardSettings, rewardErrorText, saveRewardSettings, type RewardSettings } from '../../lib/rewards';
import { Button, Card, Field, Input, Notice } from '../../ui/primitives';
import { ReasonDialog } from '../../ui/ReasonDialog';

type Draft = { hold: string; window: string; expense: string; share: string };
type Value = Omit<RewardSettings, 'updated_at'>;

/** D1 hold time, D5 referral window, per-minute direct expense and profit share (stored as basis points). */
export function RewardSettingsForm({ canManage }: { canManage: boolean }) {
  const [saved, setSaved] = useState<RewardSettings | null>(null);
  const [missing, setMissing] = useState(false);
  const [draft, setDraft] = useState<Draft>({ hold: '', window: '', expense: '', share: '' });
  const [pending, setPending] = useState<Value | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);

  const load = useCallback(async () => {
    const result = await loadRewardSettings();
    if (result.state === 'missing') return setMissing(true);
    if (result.state === 'error' || !result.data?.[0]) return setMessage({ tone: 'danger', text: 'Settings load kora jayni.' });
    const s = result.data[0];
    setSaved(s);
    setDraft({
      hold: String(s.hold_days),
      window: String(s.referral_window_days),
      expense: paisaToInput(s.direct_expense_per_minute_paisa),
      share: String(s.referral_share_bps / 100),
    });
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function propose() {
    setMessage(null);
    const hold = Number(draft.hold);
    const window = Number(draft.window);
    const expense = parseTaka(draft.expense);
    const sharePercent = Number(draft.share);
    if (!Number.isInteger(hold) || hold < 0 || hold > 90) return setMessage({ tone: 'danger', text: 'Hold 0 theke 90 din.' });
    if (!Number.isInteger(window) || window < 1 || window > 365) return setMessage({ tone: 'danger', text: 'Referral window 1 theke 365 din.' });
    if (expense === null) return setMessage({ tone: 'danger', text: 'Expense taka-y likhun (jemon 0.50).' });
    if (!Number.isFinite(sharePercent) || sharePercent < 0 || sharePercent > 100 || Math.round(sharePercent * 100) !== sharePercent * 100) {
      return setMessage({ tone: 'danger', text: 'Share 0 theke 100%, max 2 decimal.' });
    }
    setPending({ hold_days: hold, referral_window_days: window, direct_expense_per_minute_paisa: expense, referral_share_bps: Math.round(sharePercent * 100) });
  }

  async function confirm(reason: string) {
    if (!pending) return;
    setBusy(true);
    setError('');
    const result = await saveRewardSettings(pending, reason);
    setBusy(false);
    if (result.state !== 'ok') {
      setError(result.state === 'error' ? rewardErrorText(result.message) : 'RPC paoa jayni.');
      return;
    }
    setPending(null);
    setMessage({ tone: 'ok', text: 'Reward settings save hoyeche. Notun reward/referral theke cholbe.' });
    await load();
  }

  if (missing) {
    return <Notice tone="warn">V3 reward migration (PR 8, 003) apply kora nei.</Notice>;
  }

  const disabled = !canManage || !saved;

  return (
    <Card className="grid gap-5">
      <div>
        <h2 className="text-base font-bold">Reward settings</h2>
        <p className="mt-1 text-sm text-ink-soft">
          Referral reward = (guest-er paid usage − listener earning − direct expense − refund) × share. Referrer listener-er nijer shathe session dhora
          hoy na (D7). Shob taka-paisa-y.
        </p>
        {saved && <p className="mt-1 text-xs text-ink-soft">Shesh change: {dhakaTime(saved.updated_at)}</p>}
      </div>
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Hold (din)" hint="Reward koto din held thakbe, tarpor release (D1).">
          <Input inputMode="numeric" disabled={disabled} value={draft.hold} onChange={(e) => setDraft((d) => ({ ...d, hold: e.target.value }))} />
        </Field>
        <Field label="Referral window (din)" hint="Guest registration theke koto din-er usage dhora hobe (D5).">
          <Input inputMode="numeric" disabled={disabled} value={draft.window} onChange={(e) => setDraft((d) => ({ ...d, window: e.target.value }))} />
        </Field>
        <Field label="Direct expense (৳ / min)" hint="Agora, SMS, gateway: proti paid minute-e (D5).">
          <Input inputMode="decimal" disabled={disabled} value={draft.expense} onChange={(e) => setDraft((d) => ({ ...d, expense: e.target.value }))} />
        </Field>
        <Field label="Referral share (%)" hint="Positive contribution-er koto % reward. Default 20%.">
          <Input inputMode="decimal" disabled={disabled} value={draft.share} onChange={(e) => setDraft((d) => ({ ...d, share: e.target.value }))} />
        </Field>
      </div>
      {canManage && <Button className="justify-self-start" disabled={disabled} onClick={propose}>Settings save korun</Button>}
      <ReasonDialog
        open={pending !== null}
        title="Reward settings change confirm korun"
        summary={pending && saved && (
          <ul className="grid gap-1">
            <li>Hold: {saved.hold_days} → <strong>{pending.hold_days}</strong> din</li>
            <li>Window: {saved.referral_window_days} → <strong>{pending.referral_window_days}</strong> din</li>
            <li>Expense: {taka(saved.direct_expense_per_minute_paisa)} → <strong>{taka(pending.direct_expense_per_minute_paisa)}</strong> / min</li>
            <li>Share: {saved.referral_share_bps / 100}% → <strong>{pending.referral_share_bps / 100}%</strong></li>
          </ul>
        )}
        busy={busy}
        error={error}
        onConfirm={(reason) => void confirm(reason)}
        onClose={() => { setPending(null); setError(''); }}
      />
    </Card>
  );
}
