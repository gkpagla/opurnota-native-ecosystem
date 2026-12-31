'use client';

import { useCallback, useEffect, useState } from 'react';
import { getSupabase } from '../lib/supabase';
import { Notice, Switch } from '../ui/primitives';
import { ReasonDialog } from '../ui/ReasonDialog';

type St = { random_on: boolean; direct_on: boolean };
type Pending = { random_on: boolean; direct_on: boolean; label: string };

/** Listener page: two switches. Random = the "Call now" requests; Direct = sessions asked for this Listener by name. Chat, wallet, withdrawal, admin calls and booked sessions are not affected. */
export function ListenerCallSwitches({ userId }: { userId: string }) {
  const [st, setSt] = useState<St | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');

  const load = useCallback(async () => {
    const { data } = await getSupabase().rpc('admin_listener_call_status', { p_user: userId });
    if (data) setSt(data as St);
  }, [userId]);
  useEffect(() => { void load(); }, [load]);

  async function confirm(reason: string) {
    if (!pending) return;
    setBusy(true); setError('');
    const r = await getSupabase().rpc('admin_listener_call_set', { p_user: userId, p_random_on: pending.random_on, p_direct_on: pending.direct_on, p_reason: reason });
    setBusy(false);
    if (r.error) { setError('Not saved. Try again.'); return; }
    setNote('Saved.'); setPending(null); void load();
  }

  if (!st) return null;
  return (
    <div className="grid gap-3 rounded-xl border border-line p-3">
      <h3 className="text-sm font-bold">Session requests (সেশন রিকোয়েস্ট)</h3>
      {note && <Notice tone="ok">{note}</Notice>}
      <div className="flex items-center justify-between gap-3">
        <div className="text-sm"><b>Random</b><p className="text-xs text-ink-soft">Instant (random) requests ring this Listener</p></div>
        <Switch label="Random" checked={st.random_on} onChange={(v) => setPending({ random_on: v, direct_on: st.direct_on, label: `Random ${v ? 'ON' : 'OFF'}` })} />
      </div>
      <div className="flex items-center justify-between gap-3">
        <div className="text-sm"><b>Direct</b><p className="text-xs text-ink-soft">Requests for this Listener by name</p></div>
        <Switch label="Direct" checked={st.direct_on} onChange={(v) => setPending({ random_on: st.random_on, direct_on: v, label: `Direct ${v ? 'ON' : 'OFF'}` })} />
      </div>
      <p className="text-xs text-ink-soft">Chat, wallet, withdrawal, admin calls, running sessions and booked sessions stay the same.</p>
      <ReasonDialog
        open={pending !== null}
        title="Change session requests?"
        summary={pending ? <>{pending.label}</> : null}
        reasons={['অ্যাডমিনের সিদ্ধান্ত', 'শ্রোতার অনুরোধ', 'পর্যালোচনা চলছে']}
        confirmLabel="Confirm"
        busy={busy}
        error={error}
        onConfirm={(reason) => void confirm(reason)}
        onClose={() => { if (!busy) { setPending(null); setError(''); } }}
      />
    </div>
  );
}
