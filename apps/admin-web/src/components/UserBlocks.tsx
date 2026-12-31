'use client';

import { useCallback, useEffect, useState } from 'react';
import { getSupabase } from '../lib/supabase';
import { Button, Notice } from '../ui/primitives';
import { ReasonDialog } from '../ui/ReasonDialog';

type Blk = { kind: 'call' | 'chat'; blocker_id: string; blocked_id: string; blocker_name: string; blocked_name: string; audio: boolean; video: boolean; reason_code?: string | null; reason_note?: string | null };
const REASON_LABELS: Record<string, string> = { rude: 'ভালোভাবে কথা বলেননি', obscene: 'অশালীন কথা বা অনুরোধ', annoying: 'বারবার বিরক্ত করা', other: 'অন্য কারণ' };

/** Who blocked whom (call + chat) for this user, with audited removal (users.manage). */
export function UserBlocks({ userId }: { userId: string }) {
  const [list, setList] = useState<Blk[]>([]);
  const [pending, setPending] = useState<Blk | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');

  const load = useCallback(async () => {
    const { data } = await getSupabase().rpc('admin_user_blocks_checked', { p_user: userId });
    setList((data as Blk[] | null) ?? []);
  }, [userId]);
  useEffect(() => { void load(); }, [load]);

  async function confirm(reason: string) {
    if (!pending) return;
    setBusy(true); setError('');
    const r = await getSupabase().rpc('admin_remove_block_checked', { p_kind: pending.kind, p_blocker: pending.blocker_id, p_blocked: pending.blocked_id, p_reason: reason });
    setBusy(false);
    if (r.error) { setError('Not done. Try again.'); return; }
    setNote('Block removed.'); setPending(null); void load();
  }
  const label = (b: Blk) => (b.kind === 'chat' ? 'Chat' : [b.audio && 'Audio', b.video && 'Video'].filter(Boolean).join(' + ') + ' session');

  return (
    <div className="grid gap-3 rounded-xl border border-line p-3">
      <h3 className="text-sm font-bold">Blocks (ব্লক তালিকা)</h3>
      {note && <Notice tone="ok">{note}</Notice>}
      {list.length === 0 && <p className="text-xs text-ink-soft">No blocks.</p>}
      {list.map((b) => (
        <div key={b.kind + b.blocker_id + b.blocked_id} className="grid gap-1 text-sm">
          <div className="flex items-center justify-between gap-2">
            <span>{b.blocker_name} blocked {b.blocked_name} · {label(b)}</span>
            <Button variant="secondary" onClick={() => setPending(b)}>Remove block</Button>
          </div>
          {REASON_LABELS[b.reason_code ?? ''] && <p className="text-xs text-ink-soft">Reason (told to {b.blocked_name}): {REASON_LABELS[b.reason_code ?? '']}</p>}
          {b.reason_note && <p className="text-xs text-ink-soft">Written by {b.blocker_name} (admin only): {b.reason_note}</p>}
        </div>
      ))}
      <ReasonDialog
        open={pending !== null}
        title="Remove this block?"
        summary={pending ? <>{pending.blocker_name} → {pending.blocked_name} ({label(pending)})</> : null}
        reasons={['ব্যবহারকারীর অনুরোধ', 'ভুল করে ব্লক হয়েছিল']}
        confirmLabel="Confirm"
        busy={busy}
        error={error}
        onConfirm={(reason) => void confirm(reason)}
        onClose={() => { if (!busy) { setPending(null); setError(''); } }}
      />
    </div>
  );
}
