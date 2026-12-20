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
    if (result.state === 'error' || !result.data?.[0]) return setMessage({ tone: 'danger', text: "Could not load settings." });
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
    if (!Number.isInteger(hold) || hold < 0 || hold > 90) return setMessage({ tone: 'danger', text: "Wait 0 to 90 days." });
    if (!Number.isInteger(window) || window < 1 || window > 365) return setMessage({ tone: 'danger', text: "Referral window must be 1 to 365 days." });
    if (expense === null) return setMessage({ tone: 'danger', text: "Enter cost in taka (e.g. 0.50)." });
    if (!Number.isFinite(sharePercent) || sharePercent < 0 || sharePercent > 100 || Math.round(sharePercent * 100) !== sharePercent * 100) {
      return setMessage({ tone: 'danger', text: "Share 0 to 100%, max 2 decimals." });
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
      setError(result.state === 'error' ? rewardErrorText(result.message) : 'RPC not found.');
      return;
    }
    setPending(null);
    setMessage({ tone: 'ok', text: "Reward settings saved. New rewards/referrals will use them." });
    await load();
  }

  if (missing) {
    return <Notice tone="warn">The V3 rewards migration (PR 8, 003) is not applied.</Notice>;
  }

  const disabled = !canManage || !saved;

  return (
    <Card className="grid gap-5">
      <div>
        <h2 className="text-base font-bold">Reward settings</h2>
        <p className="mt-1 text-sm text-ink-soft">
          Referral reward = (Guest’s paid usage − Listener earnings − direct cost − refunds) × share. Sessions with the referring Listener are excluded
          does not apply (D7). All money in paisa.
        </p>
        {saved && <p className="mt-1 text-xs text-ink-soft">Last change: {dhakaTime(saved.updated_at)}</p>}
      </div>
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Waiting period (days)" hint="How many days rewards are held, then release (D1).">
          <Input inputMode="numeric" disabled={disabled} value={draft.hold} onChange={(e) => setDraft((d) => ({ ...d, hold: e.target.value }))} />
        </Field>
        <Field label="Referral window (days)" hint="How many days of usage after Guest registration are counted (D5).">
          <Input inputMode="numeric" disabled={disabled} value={draft.window} onChange={(e) => setDraft((d) => ({ ...d, window: e.target.value }))} />
        </Field>
        <Field label="Direct cost (৳ / minute)" hint="Agora, SMS, gateway: per paid minute (D5).">
          <Input inputMode="decimal" disabled={disabled} value={draft.expense} onChange={(e) => setDraft((d) => ({ ...d, expense: e.target.value }))} />
        </Field>
        <Field label="Referral share (%)" hint="Reward % of positive contribution. 20% by default.">
          <Input inputMode="decimal" disabled={disabled} value={draft.share} onChange={(e) => setDraft((d) => ({ ...d, share: e.target.value }))} />
        </Field>
      </div>
      {canManage && <Button className="justify-self-start" disabled={disabled} onClick={propose}>Save settings</Button>}
      <ReasonDialog
        reasons={["পুরস্কারের নীতি হালনাগাদ", "সেটিংস সংশোধন"]}
        open={pending !== null}
        title="Confirm reward settings change"
        summary={pending && saved && (
          <ul className="grid gap-1">
            <li>Wait: {saved.hold_days} → <strong>{pending.hold_days}</strong> days</li>
            <li>Window: {saved.referral_window_days} → <strong>{pending.referral_window_days}</strong> days</li>
            <li>Cost: {taka(saved.direct_expense_per_minute_paisa)} → <strong>{taka(pending.direct_expense_per_minute_paisa)}</strong> / minute</li>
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
