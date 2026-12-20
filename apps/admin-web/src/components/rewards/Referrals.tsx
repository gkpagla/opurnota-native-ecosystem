'use client';

import { useCallback, useEffect, useState } from 'react';
import { dhakaTime, taka } from '../../lib/format';
import {
  loadReferrals,
  previewReferral,
  rewardErrorText,
  settleReferral,
  type ReferralPreview,
  type ReferralRow,
} from '../../lib/rewards';
import { Badge, Button, Card, cx, EmptyState, Notice } from '../../ui/primitives';
import { ReasonDialog } from '../../ui/ReasonDialog';

const FILTERS: Array<{ id: boolean | null; label: string }> = [
  { id: false, label: "Settle pending" },
  { id: true, label: "Settled" },
  { id: null, label: "All" },
];

/** D5 window + profit formula, D7 referrer's own sessions excluded, D11 referral cash waits for KYC. */
export function Referrals({ canManage }: { canManage: boolean }) {
  const [filter, setFilter] = useState<boolean | null>(false);
  const [rows, setRows] = useState<ReferralRow[] | null>(null);
  const [missing, setMissing] = useState(false);
  const [previews, setPreviews] = useState<Record<string, ReferralPreview | 'error'>>({});
  const [pending, setPending] = useState<ReferralRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);

  const load = useCallback(async () => {
    setRows(null);
    const result = await loadReferrals(filter);
    if (result.state === 'missing') {
      setMissing(true);
      setRows([]);
      return;
    }
    if (result.state === 'error') setMessage({ tone: 'danger', text: "Could not load the referral list." });
    setRows(result.state === 'ok' ? result.data ?? [] : []);
  }, [filter]);

  useEffect(() => {
    void load();
  }, [load]);

  async function preview(row: ReferralRow) {
    const result = await previewReferral(row.referred_guest_id);
    setPreviews((p) => ({ ...p, [row.referred_guest_id]: result.state === 'ok' && result.data?.[0] ? result.data[0] : 'error' }));
  }

  async function confirm(reason: string) {
    if (!pending) return;
    setBusy(true);
    setError('');
    const result = await settleReferral(pending.referred_guest_id, reason);
    setBusy(false);
    if (result.state !== 'ok') {
      setError(result.state === 'error' ? rewardErrorText(result.message) : 'RPC not found.');
      return;
    }
    const amount = Number(result.data ?? 0);
    setMessage({
      tone: 'ok',
      text: amount > 0 ? `Settled: ${taka(amount)} Held reward created.` : 'Settled. Contribution is not positive, so there is no reward.',
    });
    setPending(null);
    await load();
  }

  if (missing) {
    return <Notice tone="warn">v3_admin_referrals is missing in this project. Apply the PR 8 V3 migrations (003, 005).</Notice>;
  }

  const now = Date.now();

  return (
    <div className="grid gap-4">
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      <Card className="p-0">
        <div className="flex flex-wrap gap-2 border-b border-line p-4">
          {FILTERS.map((f) => (
            <button
              key={f.label}
              type="button"
              aria-pressed={filter === f.id}
              onClick={() => setFilter(f.id)}
              className={cx('rounded-lg border px-3 py-1.5 text-sm font-semibold', filter === f.id ? 'border-primary bg-primary text-on-primary' : 'border-line text-ink-soft')}
            >
              {f.label}
            </button>
          ))}
        </div>
        {rows === null ? (
          <p role="status" className="p-5 text-sm text-ink-soft">Loading…</p>
        ) : rows.length === 0 ? (
          <div className="p-5"><EmptyState>No referrals.</EmptyState></div>
        ) : (
          <ul className="divide-y divide-line">
            {rows.map((row) => {
              const windowOver = new Date(row.window_end).getTime() <= now;
              const p = previews[row.referred_guest_id];
              return (
                <li key={row.referred_guest_id} className="grid gap-3 px-5 py-4 text-sm">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold">
                        {row.guest_nickname ?? row.referred_guest_id.slice(0, 8)}
                        <span className="font-normal text-ink-soft"> ← {row.referrer_nickname ?? row.referrer_listener_id.slice(0, 8)} ({row.code})</span>
                      </p>
                      <p className="text-xs text-ink-soft">
                        Registration {dhakaTime(row.registered_at)} · window ended {dhakaTime(row.window_end)}
                      </p>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {row.settled_at ? <Badge tone="ok">Settled {dhakaTime(row.settled_at)}</Badge> : windowOver ? <Badge tone="primary">Settle ready</Badge> : <Badge>Window running</Badge>}
                        <Badge tone={row.referrer_kyc_verified ? 'ok' : 'warn'}>{row.referrer_kyc_verified ? "Referrer identity verified" : "Referrer identity verification pending"}</Badge>
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <Button variant="secondary" className="min-h-8 px-3 text-xs" onClick={() => void preview(row)}>View figures</Button>
                      {canManage && !row.settled_at && (
                        <Button className="min-h-8 px-3 text-xs" disabled={!windowOver} onClick={() => setPending(row)}>Settle</Button>
                      )}
                    </div>
                  </div>
                  {p === 'error' && <p className="text-xs text-danger-ink">Could not load figures.</p>}
                  {p && p !== 'error' && (
                    <dl className="grid grid-cols-2 gap-2 rounded-xl bg-surface-2 p-3 text-xs sm:grid-cols-6">
                      {[
                        ['Guest paid', p.usage_paisa],
                        ['Listener earning', -p.listener_paisa],
                        ['Expense', -p.expense_paisa],
                        ['Refund', -p.refund_paisa],
                        ['Contribution', p.contribution_paisa],
                        ['Reward', p.reward_paisa],
                      ].map(([label, value]) => (
                        <div key={label as string}>
                          <dt className="text-ink-soft">{label}</dt>
                          <dd className="font-semibold tabular-nums">{taka(Number(value))}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      <p className="text-xs text-ink-soft">
        Calculation: paid usage within the time window from the referred Guest’s registration, excluding sessions with the referring Listener (D7). Settle gives positive
        If so, the held reward is released. Referral rewards go to the wallet only when the referrer’s identity verification is complete (D11).
      </p>
      <ReasonDialog
        reasons={["রেফারেলের হিসাব যাচাই করা হয়েছে"]}
        open={pending !== null}
        title="Settle the referral?"
        summary={pending && (
          <p>
            {pending.guest_nickname ?? pending.referred_guest_id.slice(0, 8)} ← {pending.referrer_nickname ?? pending.referrer_listener_id.slice(0, 8)}. Settle only once
            . If there is a reward, it will be held.
          </p>
        )}
        confirmLabel="Settle"
        busy={busy}
        error={error}
        onConfirm={(reason) => void confirm(reason)}
        onClose={() => { setPending(null); setError(''); }}
      />
    </div>
  );
}
