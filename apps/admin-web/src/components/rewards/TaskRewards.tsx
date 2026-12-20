'use client';

import { useCallback, useEffect, useState } from 'react';
import { dhakaTime, paisaToInput, parseTaka, taka } from '../../lib/format';
import {
  loadTaskQueue,
  loadTasks,
  reviewTask,
  rewardErrorText,
  setTaskReward,
  type TaskQueueRow,
  type TaskRow,
} from '../../lib/rewards';
import { Badge, Button, Card, EmptyState, Input, Notice, Select } from '../../ui/primitives';
import { ReasonDialog } from '../../ui/ReasonDialog';

type Pending =
  | { kind: 'reward'; task: TaskRow; rewardKind: TaskRow['reward_kind']; paisa: number | null }
  | { kind: 'review'; row: TaskQueueRow; approve: boolean };

const KIND_LABEL: Record<TaskRow['reward_kind'], string> = { none: "None", badge: 'Badge', cash: 'Cash (৳)' };

/** D6: Admin sets a fixed reward per task; the amount is locked when a Listener accepts. Approving creates a held reward (D1). */
export function TaskRewards({ canManage }: { canManage: boolean }) {
  const [tasks, setTasks] = useState<TaskRow[] | null>(null);
  const [queue, setQueue] = useState<TaskQueueRow[] | null>(null);
  const [missing, setMissing] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, { kind: TaskRow['reward_kind']; amount: string }>>({});
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);

  const load = useCallback(async () => {
    const [t, q] = await Promise.all([loadTasks(), loadTaskQueue()]);
    if (t.state === 'missing' || q.state === 'missing') {
      setMissing(true);
    }
    const taskRows = t.state === 'ok' ? t.data ?? [] : [];
    setTasks(taskRows);
    setQueue(q.state === 'ok' ? q.data ?? [] : []);
    setDrafts(Object.fromEntries(taskRows.map((task) => [task.id, { kind: task.reward_kind, amount: task.reward_paisa ? paisaToInput(task.reward_paisa) : '' }])));
    if (t.state === 'error' || q.state === 'error') setMessage({ tone: 'danger', text: "Could not load tasks." });
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function proposeReward(task: TaskRow) {
    setMessage(null);
    const draft = drafts[task.id];
    if (!draft) return;
    let paisa: number | null = null;
    if (draft.kind === 'cash') {
      paisa = parseTaka(draft.amount);
      if (paisa === null || paisa < 1 || paisa > 10_000_000) {
        setMessage({ tone: 'danger', text: "Cash reward must be between ৳0.01 and ৳1,00,000." });
        return;
      }
    }
    setPending({ kind: 'reward', task, rewardKind: draft.kind, paisa });
  }

  async function confirm(reason: string) {
    if (!pending) return;
    setBusy(true);
    setError('');
    const result = pending.kind === 'reward'
      ? await setTaskReward(pending.task.id, pending.rewardKind, pending.paisa, reason)
      : await reviewTask(pending.row.participation_id, pending.approve, reason);
    setBusy(false);
    if (result.state !== 'ok') {
      setError(result.state === 'error' ? rewardErrorText(result.message) : 'RPC not found.');
      return;
    }
    setMessage({
      tone: 'ok',
      text: pending.kind === 'reward'
        ? 'Task reward saved. Amounts for Listeners who already accepted will not change.'
        : pending.approve ? 'Approved. If it has a cash reward, it is pending.' : 'Cancelled.',
    });
    setPending(null);
    await load();
  }

  return (
    <div className="grid gap-4">
      {missing && <Notice tone="warn">Some V3 RPCs (v3_admin_tasks / v3_admin_task_queue) are missing in this project. Apply the PR 8 migration.</Notice>}
      {message && <Notice tone={message.tone}>{message.text}</Notice>}

      <Card className="p-0">
        <h2 className="border-b border-line px-5 py-4 text-base font-bold">Review list</h2>
        {queue === null ? (
          <p role="status" className="p-5 text-sm text-ink-soft">Loading…</p>
        ) : queue.length === 0 ? (
          <div className="p-5"><EmptyState>No tasks to review.</EmptyState></div>
        ) : (
          <ul className="divide-y divide-line">
            {queue.map((row) => (
              <li key={row.participation_id} className="grid gap-2 px-5 py-4 text-sm md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{row.task_title_bn}</span>
                    <Badge tone={row.status === 'appealed' ? 'warn' : 'primary'}>{row.status}</Badge>
                  </div>
                  <p className="text-xs text-ink-soft">{row.listener_nickname ?? row.listener_id.slice(0, 8)} · {dhakaTime(row.submitted_at)}</p>
                  {row.proof && <p className="mt-1 break-words rounded-lg bg-surface-2 p-2 text-xs">Proof: {row.proof}</p>}
                  {row.appeal_text && <p className="mt-1 break-words text-xs">Appeal: {row.appeal_text}</p>}
                </div>
                {canManage && (
                  <div className="flex gap-2">
                    <Button variant="secondary" className="min-h-8 px-3 text-xs" onClick={() => setPending({ kind: 'review', row, approve: false })}>Cancel</Button>
                    <Button className="min-h-8 px-3 text-xs" onClick={() => setPending({ kind: 'review', row, approve: true })}>Approve</Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="p-0">
        <h2 className="border-b border-line px-5 py-4 text-base font-bold">Task reward</h2>
        {tasks === null ? (
          <p role="status" className="p-5 text-sm text-ink-soft">Loading…</p>
        ) : tasks.length === 0 ? (
          <div className="p-5"><EmptyState>No tasks.</EmptyState></div>
        ) : (
          <ul className="divide-y divide-line">
            {tasks.map((task) => {
              const draft = drafts[task.id] ?? { kind: task.reward_kind, amount: '' };
              const dirty = draft.kind !== task.reward_kind || (draft.kind === 'cash' && parseTaka(draft.amount) !== task.reward_paisa);
              return (
                <li key={task.id} className="grid gap-3 px-5 py-4 text-sm md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{task.title_bn}</span>
                      <Badge tone={task.active ? 'ok' : 'neutral'}>{task.active ? "Active" : "Off"}</Badge>
                    </div>
                    <p className="text-xs text-ink-soft">
                      {task.track} · now: {task.reward_kind === 'cash' && task.reward_paisa ? taka(task.reward_paisa) : KIND_LABEL[task.reward_kind]}
                      {task.deadline_at && ` · deadline ${dhakaTime(task.deadline_at)}`}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Select
                      aria-label="Reward kind"
                      className="min-h-9 !w-36 text-xs"
                      disabled={!canManage}
                      value={draft.kind}
                      onChange={(e) => setDrafts((d) => ({ ...d, [task.id]: { ...draft, kind: e.target.value as TaskRow['reward_kind'] } }))}
                    >
                      {(Object.keys(KIND_LABEL) as TaskRow['reward_kind'][]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
                    </Select>
                    {draft.kind === 'cash' && (
                      <Input
                        aria-label="Taka"
                        inputMode="decimal"
                        placeholder="৳"
                        className="min-h-9 !w-24 text-xs"
                        disabled={!canManage}
                        value={draft.amount}
                        onChange={(e) => setDrafts((d) => ({ ...d, [task.id]: { ...draft, amount: e.target.value } }))}
                      />
                    )}
                    {canManage && <Button className="min-h-9 px-3 text-xs" disabled={!dirty} onClick={() => proposeReward(task)}>Save</Button>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <ReasonDialog
        reasons={pending?.kind === "reward" ? ["টাস্কের পুরস্কার হালনাগাদ"] : pending?.approve ? ["টাস্ক সম্পন্ন হয়েছে"] : ["টাস্কের শর্ত পূরণ হয়নি", "প্রমাণ যাচাই করা যায়নি"]}
        open={pending !== null}
        title={pending?.kind === 'reward' ? "Confirm task reward change" : pending?.approve ? "Approve the task?" : "Cancel the task?"}
        summary={pending?.kind === 'reward' ? (
          <p>
            {pending.task.title_bn}: <strong>{pending.rewardKind === 'cash' && pending.paisa ? taka(pending.paisa) : KIND_LABEL[pending.rewardKind]}</strong>. New
            will lock on accept.
          </p>
        ) : pending ? (
          <p>
            {pending.row.task_title_bn} · {pending.row.listener_nickname ?? pending.row.listener_id.slice(0, 8)}.{' '}
            {pending.approve ? "If a Cash task is done, the locked amount becomes a held reward; release after the waiting period." : "The Listener will see the reason."}
          </p>
        ) : null}
        confirmLabel={pending?.kind === 'review' ? (pending.approve ? "Approve" : "Cancel") : "Save"}
        danger={pending?.kind === 'review' && !pending.approve}
        busy={busy}
        error={error}
        onConfirm={(reason) => void confirm(reason)}
        onClose={() => { setPending(null); setError(''); }}
      />
    </div>
  );
}
