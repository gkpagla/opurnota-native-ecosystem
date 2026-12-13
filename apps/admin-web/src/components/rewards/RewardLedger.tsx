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

const FILTERS: Array<{ id: RewardStatus | null; label: string }> = [
  { id: 'held', label: 'Held' },
  { id: 'released', label: 'Released' },
  { id: 'reversed', label: 'Reversed' },
  { id: null, label: 'Shob' },
];

const STATUS_TONE = { held: 'warn', released: 'ok', reversed: 'danger' } as const;

type Pending = { kind: 'reverse'; reward: RewardRow } | { kind: 'release' };

export function RewardLedger({ canManage }: { canManage: boolean }) {
  const [filter, setFilter] = useState<RewardStatus | null>('held');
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
      setMessage({ tone: 'danger', text: 'Reward list load kora jayni.' });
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
      setError(result.state === 'error' ? rewardErrorText(result.message) : 'RPC paoa jayni.');
      return;
    }
    setMessage({
      tone: 'ok',
      text: pending.kind === 'reverse'
        ? 'Reward reverse hoyeche. Wallet-e kono taka jayni.'
        : `${result.data ?? 0}-ta reward main wallet-e transfer hoyeche (proti reward ekbar-i).`,
    });
    setPending(null);
    await load();
  }

  if (missing) {
    return (
      <Notice tone="warn" title="V3 reward migration ei project-e apply kora nei">
        <code>supabase/sandbox/v3/003_rewards_referrals_consent.sql</code> (PR 8) sandbox-e apply korle ei tab chalu hobe.
      </Notice>
    );
  }

  return (
    <div className="grid gap-4">
      {filter === 'held' && (
        <div className="grid gap-4 sm:grid-cols-3">
          <Stat label="Held (mot)" value={taka(totals.held)} hint="Verification/hold cholche" />

          <Stat label="Release ready" value={taka(totals.due)} hint={`${totals.dueCount}-ta reward ekhon release hobe`} />
          <div className="flex items-end">
            {canManage && (
              <Button className="w-full" disabled={totals.dueCount === 0} onClick={() => setPending({ kind: 'release' })}>
                Ready reward release korun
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
          <p role="status" className="p-5 text-sm text-ink-soft">Load hocche…</p>
        ) : rows.length === 0 ? (
          <div className="p-5"><EmptyState>Kono reward nei.</EmptyState></div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[44rem] text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-ink-soft">
                <tr className="border-b border-line">
                  <th className="px-4 py-2.5">Listener</th>
                  <th className="px-4 py-2.5">Source</th>
                  <th className="px-4 py-2.5 text-right">Amount</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Hold shesh</th>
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
                          <p className="text-xs text-ink-soft">{row.kyc_verified ? 'KYC verified' : 'KYC hoyni'}</p>
                        )}
                      </td>
                      <td className="px-4 py-3">{row.source_kind === 'task' ? 'Task' : 'Referral'}</td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums">{taka(Number(row.amount_paisa))}</td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1">
                          <Badge tone={STATUS_TONE[row.status]}>{row.status}</Badge>
                          {block && <Badge>{BLOCK_TEXT[block]}</Badge>}
                        </div>
                        {row.reversed_reason && <p className="mt-1 text-xs text-ink-soft">Karon: {row.reversed_reason}</p>}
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
        Release: hold shesh, flag ON, account blocked na, ar referral hole KYC verified, tobei ekbar main wallet-e jay (cash_ledger bonus). Released reward
        reverse kora jay na.
      </p>
      <ReasonDialog
        open={pending !== null}
        title={pending?.kind === 'reverse' ? 'Reward reverse korben?' : 'Ready reward release korben?'}
        summary={pending?.kind === 'reverse' ? (
          <p>
            {pending.reward.listener_nickname ?? pending.reward.listener_id.slice(0, 8)} · {taka(Number(pending.reward.amount_paisa))} ·{' '}
            {pending.reward.source_kind === 'task' ? 'Task' : 'Referral'}. Listener ei taka pabe na.
          </p>
        ) : (
          <p>{totals.dueCount}-ta reward ({taka(totals.due)}) main wallet-e jabe. Flag OFF, KYC baki ba blocked account-er reward held thakbe.</p>
        )}
        confirmLabel={pending?.kind === 'reverse' ? 'Reverse' : 'Release'}
        danger={pending?.kind === 'reverse'}
        busy={busy}
        error={error}
        onConfirm={(reason) => void confirm(reason)}
        onClose={() => { setPending(null); setError(''); }}
      />
    </div>
  );
}
