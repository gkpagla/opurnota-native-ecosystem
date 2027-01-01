'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { dhakaTime, taka } from '../../lib/format';
import {
  BLOCK_TEXT,
  loadRewards,
  releaseDueRewards,
  reverseReward,
  rewardErrorText,
  type RewardRow,
  type RewardStatus,
} from '../../lib/rewards';
import { Badge, Button, Card, cx, EmptyState, Notice, Stat } from '../../ui/primitives';
import { ReasonDialog } from '../../ui/ReasonDialog';
import { useKeptState } from '../../lib/nav';

const FILTERS: Array<{ id: RewardStatus | null; label: string }> = [
  { id: 'held', label: "Held" },
  { id: 'released', label: "Released" },
  { id: 'reversed', label: "Reversed" },
  { id: null, label: "All" },
];

const STATUS_TONE = { held: 'warn', released: 'ok', reversed: 'danger' } as const;

type Pending = { kind: 'reverse'; reward: RewardRow } | { kind: 'release' };

export function RewardLedger({ canManage }: { canManage: boolean }) {
  const [filter, setFilter] = useKeptState<RewardStatus | null>('filter', 'held');
  const [rows, setRows] = useState<RewardRow[] | null>(null);
  const [missing, setMissing] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);

  const load = useCallback(async () => {
    setRows(null);
    const result = await loadRewards(filter);
    if (result.state === 'missing') {
      setMissing(true);
      setRows([]);
    } else if (result.state === 'error') {
      setMessage({ tone: 'danger', text: "Could not load the reward list." });
      setRows([]);
    } else {
      setRows(result.data ?? []);
    }
  }, [filter]);

  useEffect(() => {
    void load();
  }, [load]);

  const now = Date.now();
  const totals = useMemo(() => {
    const list = rows ?? [];
    const held = list.filter((r) => r.status === 'held');
    // Ready = nothing blocks release. Uses the server's reason when v3_admin_reward_list provides it.
    const due = held.filter((r) => (r.release_blocked_reason !== undefined ? r.release_blocked_reason === null : new Date(r.hold_until).getTime() <= now));
    return {
      held: held.reduce((sum, r) => sum + Number(r.amount_paisa), 0),
      due: due.reduce((sum, r) => sum + Number(r.amount_paisa), 0),
      dueCount: due.length,
    };
  }, [rows, now]);

  async function confirm(reason: string) {
    if (!pending) return;
    setBusy(true);
    setError('');
    const result = pending.kind === 'reverse' ? await reverseReward(pending.reward.id, reason) : await releaseDueRewards(reason);
    setBusy(false);
    if (result.state !== 'ok') {
      setError(result.state === 'error' ? rewardErrorText(result.message) : 'RPC not found.');
      return;
    }
    setMessage({
      tone: 'ok',
      text: pending.kind === 'reverse'
        ? 'Reward reversed. No money went to the wallet.'
        : `${result.data ?? 0}reward transferred to the main wallet (once per reward).`,
    });
    setPending(null);
    await load();
  }

  if (missing) {
    return (
      <Notice tone="warn" title="The V3 rewards migration is not applied in this project">
        <code>supabase/sandbox/v3/003_rewards_referrals_consent.sql</code> (PR 8) applying it in the sandbox will enable this tab.
      </Notice>
    );
  }

  return (
    <div className="grid gap-4">
      {filter === 'held' && (
        <div className="grid gap-4 sm:grid-cols-3">
          <Stat label="Held (total)" value={taka(totals.held)} hint="Verification/hold in progress" />

          <Stat label="Ready to release" value={taka(totals.due)} hint={`${totals.dueCount}reward will be released now`} />
          <div className="flex items-end">
            {canManage && (
              <Button className="w-full" disabled={totals.dueCount === 0} onClick={() => setPending({ kind: 'release' })}>
                Release ready rewards
              </Button>
            )}
          </div>
        </div>
      )}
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
          <div className="p-5"><EmptyState>No rewards.</EmptyState></div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[44rem] text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-ink-soft">
                <tr className="border-b border-line">
                  <th className="px-4 py-2.5">Listener</th>
                  <th className="px-4 py-2.5">Source</th>
                  <th className="px-4 py-2.5 text-right">Amount</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Wait over</th>
                  <th className="px-4 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((row) => {
                  const block = row.status === 'held'
                    ? row.release_blocked_reason ?? (new Date(row.hold_until).getTime() > now ? 'hold' : null)
                    : null;
                  return (
                    <tr key={row.id}>
                      <td className="px-4 py-3">
                        <p className="font-semibold">{row.listener_nickname ?? row.listener_id.slice(0, 8)}</p>
                        {row.kyc_verified != null && (
                          <p className="text-xs text-ink-soft">{row.kyc_verified ? "Identity verification complete" : "Identity not verified"}</p>
                        )}
                      </td>
                      <td className="px-4 py-3">{row.source_kind === 'task' ? "Task" : "Referral"}</td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums">{taka(Number(row.amount_paisa))}</td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1">
                          <Badge tone={STATUS_TONE[row.status]}>{row.status}</Badge>
                          {block && <Badge>{BLOCK_TEXT[block]}</Badge>}
                        </div>
                        {row.reversed_reason && <p className="mt-1 text-xs text-ink-soft">Reason: {row.reversed_reason}</p>}
                      </td>
                      <td className="px-4 py-3 text-xs text-ink-soft">
                        {row.status === 'released' ? `Released ${dhakaTime(row.released_at)}` : dhakaTime(row.hold_until)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {canManage && row.status === 'held' && (
                          <Button variant="secondary" className="min-h-8 px-3 text-xs" onClick={() => setPending({ kind: 'reverse', reward: row })}>
                            Reverse
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <p className="text-xs text-ink-soft">
        Release: waiting period over, feature setting on, account not blocked, and for referrals the referrer’s identity verified, then it moves once to the main wallet (cash_ledger bonus). Released reward
        cannot be reversed.
      </p>
      <ReasonDialog
        reasons={pending?.kind === "reverse" ? ["পুরস্কারের শর্ত পূরণ হয়নি", "পুরস্কারের ভুল এন্ট্রি"] : ["পুরস্কার ছাড়ার শর্ত যাচাই করা হয়েছে"]}
        open={pending !== null}
        title={pending?.kind === 'reverse' ? "Reverse the reward?" : "Release ready rewards?"}
        summary={pending?.kind === 'reverse' ? (
          <p>
            {pending.reward.listener_nickname ?? pending.reward.listener_id.slice(0, 8)} · {taka(Number(pending.reward.amount_paisa))} ·{' '}
            {pending.reward.source_kind === 'task' ? "Task" : "Referral"}. The Listener will not get this money.
          </p>
        ) : (
          <p>{totals.dueCount}reward ({taka(totals.due)}) will go to the main wallet. Rewards of accounts with the feature setting off, verification pending or blocked are held.</p>
        )}
        confirmLabel={pending?.kind === 'reverse' ? "Reverse" : "Release"}
        danger={pending?.kind === 'reverse'}
        busy={busy}
        error={error}
        onConfirm={(reason) => void confirm(reason)}
        onClose={() => { setPending(null); setError(''); }}
      />
    </div>
  );
}
