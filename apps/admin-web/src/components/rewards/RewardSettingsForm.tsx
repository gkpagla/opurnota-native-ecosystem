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
    if (result.state === 'error' || !result.data?.[0]) return setMessage({ tone: 'danger', text: "সেটিংস লোড করা যায়নি." });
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
    if (!Number.isInteger(hold) || hold < 0 || hold > 90) return setMessage({ tone: 'danger', text: "অপেক্ষা 0 থেকে 90 দিন." });
    if (!Number.isInteger(window) || window < 1 || window > 365) return setMessage({ tone: 'danger', text: "রেফারেল সময়সীমা 1 থেকে 365 দিন." });
    if (expense === null) return setMessage({ tone: 'danger', text: "খরচ টাকায় লিখুন (যেমন 0.50)." });
    if (!Number.isFinite(sharePercent) || sharePercent < 0 || sharePercent > 100 || Math.round(sharePercent * 100) !== sharePercent * 100) {
      return setMessage({ tone: 'danger', text: "অংশ 0 থেকে 100%, max 2 decimal." });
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
      setError(result.state === 'error' ? rewardErrorText(result.message) : 'RPC পাওয়া যায়নি।');
      return;
    }
    setPending(null);
    setMessage({ tone: 'ok', text: "পুরস্কারের সেটিংস সংরক্ষণ হয়েছে. নতুন reward/referral থেকে চলবে." });
    await load();
  }

  if (missing) {
    return <Notice tone="warn">V3 পুরস্কার মাইগ্রেশন (PR 8, 003) প্রয়োগ করা নেই.</Notice>;
  }

  const disabled = !canManage || !saved;

  return (
    <Card className="grid gap-5">
      <div>
        <h2 className="text-base font-bold">পুরস্কারের সেটিংস</h2>
        <p className="mt-1 text-sm text-ink-soft">
          রেফারেল পুরস্কার = (অতিথির পরিশোধিত usage − শ্রোতা আয় − direct খরচ − টাকা ফেরত) × অংশ. রেফারকারী শ্রোতার নিজের সঙ্গে সেশন ধরা
          হয় না (D7). সব টাকা-paisa-y.
        </p>
        {saved && <p className="mt-1 text-xs text-ink-soft">শেষ পরিবর্তন: {dhakaTime(saved.updated_at)}</p>}
      </div>
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="অপেক্ষার সময় (দিন)" hint="পুরস্কার কত দিন আটক রাখা থাকবে, তারপর ছেড়ে দিন (D1).">
          <Input inputMode="numeric" disabled={disabled} value={draft.hold} onChange={(e) => setDraft((d) => ({ ...d, hold: e.target.value }))} />
        </Field>
        <Field label="রেফারেলের সময়সীমা (দিন)" hint="অতিথি নিবন্ধন থেকে কত দিনের usage ধরা হবে (D5).">
          <Input inputMode="numeric" disabled={disabled} value={draft.window} onChange={(e) => setDraft((d) => ({ ...d, window: e.target.value }))} />
        </Field>
        <Field label="সরাসরি খরচ (৳ / মিনিট)" hint="Agora, এসএমএস, gateway: প্রতি পরিশোধিত মিনিটে (D5).">
          <Input inputMode="decimal" disabled={disabled} value={draft.expense} onChange={(e) => setDraft((d) => ({ ...d, expense: e.target.value }))} />
        </Field>
        <Field label="রেফারেলের অংশ (%)" hint="Positive অবদান-er কত % পুরস্কার. প্রাথমিকভাবে 20%.">
          <Input inputMode="decimal" disabled={disabled} value={draft.share} onChange={(e) => setDraft((d) => ({ ...d, share: e.target.value }))} />
        </Field>
      </div>
      {canManage && <Button className="justify-self-start" disabled={disabled} onClick={propose}>সেটিংস সংরক্ষণ করুন</Button>}
      <ReasonDialog
        open={pending !== null}
        title="পুরস্কারের সেটিংস পরিবর্তন নিশ্চিত করুন"
        summary={pending && saved && (
          <ul className="grid gap-1">
            <li>অপেক্ষা: {saved.hold_days} → <strong>{pending.hold_days}</strong> দিন</li>
            <li>সময়সীমা: {saved.referral_window_days} → <strong>{pending.referral_window_days}</strong> দিন</li>
            <li>খরচ: {taka(saved.direct_expense_per_minute_paisa)} → <strong>{taka(pending.direct_expense_per_minute_paisa)}</strong> / মিনিট</li>
            <li>অংশ: {saved.referral_share_bps / 100}% → <strong>{pending.referral_share_bps / 100}%</strong></li>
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
