'use client';

import { useCallback, useEffect, useState } from 'react';
import { getSupabase } from '../lib/supabase';
import { Button, Field, Input, Notice } from '../ui/primitives';
import { ReasonDialog } from '../ui/ReasonDialog';

type Sep = { id: string; other_name: string; other_phone: string; reason: string };

/** Separate two users (users.manage): no calls, bookings or chat between them; both get a notice. Lift is audited. */
export function SeparateUsers({ userId, nickname }: { userId: string; nickname: string }) {
  const [list, setList] = useState<Sep[]>([]);
  const [phone, setPhone] = useState('');
  const [pending, setPending] = useState<{ kind: 'sep' } | { kind: 'lift'; id: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');

  const load = useCallback(async () => {
    const { data } = await getSupabase().rpc('admin_separations_checked', { p_user: userId });
    setList((data as Sep[] | null) ?? []);
  }, [userId]);
  useEffect(() => { void load(); }, [load]);

  async function confirm(reason: string) {
    if (!pending) return;
    setBusy(true); setError('');
    const sb = getSupabase();
    const r = pending.kind === 'sep'
      ? await sb.rpc('admin_separate_users_checked', { p_user: userId, p_other_phone: phone, p_reason: reason })
      : await sb.rpc('admin_lift_separation_checked', { p_id: pending.id, p_reason: reason });
    setBusy(false);
    if (r.error) {
      setError(/user_not_found/.test(r.error.message) ? 'No user with this phone number.' : /already_separated/.test(r.error.message) ? 'These two are already separated.' : 'Not done. Try again.');
      return;
    }
    setNote(pending.kind === 'sep' ? 'Separated. Both users got the notice.' : 'Separation lifted.');
    setPending(null); setPhone(''); void load();
  }

  return (
    <div className="grid gap-3 rounded-xl border border-line p-3">
      <h3 className="text-sm font-bold">Separate two users (দুজনকে আলাদা করুন)</h3>
      <p className="text-xs text-ink-soft">No calls, bookings or messages between {nickname} and the other user. Ongoing calls are not cut; future bookings are cancelled with a full refund. Both get a notice.</p>
      {note && <Notice tone="ok">{note}</Notice>}
      {list.map((s) => (
        <div key={s.id} className="flex items-center justify-between gap-2 text-sm">
          <span>{s.other_name} · {s.other_phone}</span>
          <Button variant="secondary" onClick={() => setPending({ kind: 'lift', id: s.id })}>Lift</Button>
        </div>
      ))}
      <Field label="Other user's phone number">
        <Input inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
      </Field>
      <Button variant="danger" disabled={phone.replace(/\D/g, '').length < 6} onClick={() => setPending({ kind: 'sep' })}>Separate</Button>
      <ReasonDialog
        open={pending !== null}
        title={pending?.kind === 'lift' ? 'Lift separation?' : 'Separate these two users?'}
        summary={pending?.kind === 'lift' ? <>{nickname}</> : <>{nickname} and {phone}. Both will get a notice.</>}
        reasons={pending?.kind === 'lift' ? ['পর্যালোচনা সম্পন্ন', 'ভুল করে আলাদা করা হয়েছিল'] : ['হয়রানি/অভিযোগ', 'নিরাপত্তার কারণে']}
        confirmLabel="Confirm"
        danger={pending?.kind === 'sep'}
        busy={busy}
        error={error}
        onConfirm={(reason) => void confirm(reason)}
        onClose={() => { if (!busy) { setPending(null); setError(''); } }}
      />
    </div>
  );
}
